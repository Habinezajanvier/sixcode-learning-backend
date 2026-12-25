import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';

import {
  EnrollmentStatus,
  ExerciseProgressStatus,
  LessonProgressStatus,
  PublicationStatus,
} from '@/common/constants.common';
import { CourseEntity } from '@/database/models/courses.models';
import { ExerciseEntity } from '@/database/models/exercises.models';
import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { LessonEntity } from '@/database/models/lessons.models';
import {
  EnrollmentEntity,
  ExerciseProgressEntity,
  LessonProgressEntity,
} from '@/database/models/progress.models';
import { findOneOrFail } from '@/helpers/repository.helper';
import { GetProgressDto } from './dto/get-progress.dto';
import { ProgressCounts, summarize } from './progress.calculator';

interface ModuleProgressRow extends ProgressCounts {
  moduleId: string;
  courseId: string;
  title: string;
}

@Injectable()
export class ProgressService {
  constructor(
    @InjectRepository(EnrollmentEntity)
    private readonly enrollmentRepo: Repository<EnrollmentEntity>,

    @InjectRepository(LessonProgressEntity)
    private readonly lessonProgressRepo: Repository<LessonProgressEntity>,

    @InjectRepository(ExerciseProgressEntity)
    private readonly exerciseProgressRepo: Repository<ExerciseProgressEntity>,

    @InjectRepository(LearningPathEntity)
    private readonly learningPathRepo: Repository<LearningPathEntity>,

    @InjectRepository(CourseEntity)
    private readonly courseRepo: Repository<CourseEntity>,

    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,
  ) {}

  async enroll(learnerReference: string, learningPathId: string) {
    const path = await findOneOrFail(
      this.learningPathRepo,
      { where: { id: learningPathId } },
      'Learning path',
    );

    if (path.status !== PublicationStatus.PUBLISHED) {
      throw new BadRequestException('This learning path is not published');
    }

    const existing = await this.enrollmentRepo.findOneBy({
      learnerReference,
      learningPathId,
    });

    if (existing && existing.status !== EnrollmentStatus.DROPPED) {
      return existing;
    }

    const enrollment =
      existing ??
      this.enrollmentRepo.create({ learnerReference, learningPathId });

    enrollment.status = EnrollmentStatus.ACTIVE;
    enrollment.enrolledAt = new Date();
    enrollment.completedAt = null;

    return this.enrollmentRepo.save(enrollment);
  }

  findEnrollments(learnerReference: string) {
    return this.enrollmentRepo.find({
      where: { learnerReference },
      relations: { learningPath: true },
      order: { lastActivityAt: { direction: 'DESC', nulls: 'LAST' } },
    });
  }

  async drop(learnerReference: string, learningPathId: string) {
    const enrollment = await findOneOrFail(
      this.enrollmentRepo,
      { where: { learnerReference, learningPathId } },
      'Enrollment',
    );

    enrollment.status = EnrollmentStatus.DROPPED;

    await this.enrollmentRepo.save(enrollment);
  }

  async learningPathProgress(learnerReference: string, learningPathId: string) {
    const [courses, enrollment] = await Promise.all([
      this.courseRepo.find({
        where: { learningPathId, status: PublicationStatus.PUBLISHED },
        order: { position: 'ASC', createdAt: 'ASC' },
      }),
      this.enrollmentRepo.findOneBy({ learnerReference, learningPathId }),
    ]);

    if (!courses.length) {
      await findOneOrFail(
        this.learningPathRepo,
        { where: { id: learningPathId } },
        'Learning path',
      );
    }

    const rows = await this.moduleProgress(
      learnerReference,
      courses.map((course) => course.id),
    );

    return {
      learningPathId,
      enrollment,
      ...summarize(rows),
      courses: courses.map((course) => ({
        courseId: course.id,
        title: course.title,
        ...summarize(rows.filter((row) => row.courseId === course.id)),
      })),
    };
  }

  async courseProgress(learnerReference: string, courseId: string) {
    await findOneOrFail(this.courseRepo, { where: { id: courseId } }, 'Course');

    const rows = await this.moduleProgress(learnerReference, [courseId]);

    return {
      courseId,
      ...summarize(rows),
      modules: rows.map(({ moduleId, title, ...counts }) => ({
        moduleId,
        title,
        ...summarize([counts]),
      })),
    };
  }

  findLessonProgress(learnerReference: string, query: GetProgressDto) {
    const qb = this.lessonProgressRepo
      .createQueryBuilder('progress')
      .innerJoin('progress.lesson', 'lesson')
      .where('progress.learnerReference = :learnerReference', {
        learnerReference,
      });

    return this.scopeToContent(qb, 'lesson', query).getMany();
  }

  findExerciseProgress(learnerReference: string, query: GetProgressDto) {
    const qb = this.exerciseProgressRepo
      .createQueryBuilder('progress')
      .innerJoin('progress.exercise', 'exercise')
      .where('progress.learnerReference = :learnerReference', {
        learnerReference,
      });

    return this.scopeToContent(qb, 'exercise', query).getMany();
  }

  async exerciseProgress(learnerReference: string, exerciseId: string) {
    const exercise = await findOneOrFail(
      this.courseRepo.manager.getRepository(ExerciseEntity),
      { where: { id: exerciseId }, select: { id: true, maxScore: true } },
      'Exercise',
    );
    const progress = await this.exerciseProgressRepo.findOneBy({
      learnerReference,
      exerciseId,
    });

    return {
      exerciseId,
      status: progress?.status ?? null,
      attempts: progress?.attempts ?? 0,
      bestScore: progress?.bestScore ?? null,
      maxScore: exercise.maxScore,
      bestSubmissionId: progress?.bestSubmissionId ?? null,
      lastAttemptedAt: progress?.lastAttemptedAt ?? null,
      passedAt: progress?.passedAt ?? null,
    };
  }

  async updateLessonProgress(
    learnerReference: string,
    lessonId: string,
    status: LessonProgressStatus,
  ) {
    const lesson = await findOneOrFail(
      this.lessonRepo,
      { where: { id: lessonId }, relations: { module: { course: true } } },
      'Lesson',
    );

    await this.lessonProgressRepo
      .createQueryBuilder()
      .insert()
      .values({ learnerReference, lessonId })
      .orIgnore()
      .execute();

    const progress = await this.lessonProgressRepo.findOneByOrFail({
      learnerReference,
      lessonId,
    });
    const now = new Date();

    progress.lastAccessedAt = now;

    if (
      status === LessonProgressStatus.COMPLETED &&
      progress.status !== LessonProgressStatus.COMPLETED
    ) {
      progress.status = LessonProgressStatus.COMPLETED;
      progress.completedAt = now;
    }

    const saved = await this.lessonProgressRepo.save(progress);

    await this.refreshEnrollment(
      learnerReference,
      lesson.module.course.learningPathId,
    );

    return saved;
  }

  async recordExerciseAttempt(
    manager: EntityManager,
    learnerReference: string,
    exerciseId: string,
  ): Promise<number> {
    const [{ attempts }] = await manager.query<{ attempts: number }[]>(
      `INSERT INTO exercise_progress
        (learner_reference, exercise_id, status, attempts, last_attempted_at)
      VALUES ($1, $2, $3, 1, now())
      ON CONFLICT (learner_reference, exercise_id) DO UPDATE SET
        attempts = exercise_progress.attempts + 1,
        last_attempted_at = now(),
        updated_at = now()
      RETURNING attempts`,
      [learnerReference, exerciseId, ExerciseProgressStatus.ATTEMPTED],
    );

    return attempts;
  }

  async recordExerciseResult(
    manager: EntityManager,
    grade: {
      learnerReference: string;
      exerciseId: string;
      submissionId: string;
      score: number;
      passed: boolean;
    },
  ) {
    await manager.query(
      `UPDATE exercise_progress SET
        best_submission_id = CASE
          WHEN best_score IS NULL OR $3 > best_score THEN $4
          ELSE best_submission_id END,
        best_score = GREATEST(COALESCE(best_score, $3), $3),
        status = CASE WHEN $5 THEN $6 ELSE status END,
        passed_at = CASE WHEN $5 AND passed_at IS NULL THEN now() ELSE passed_at END,
        updated_at = now()
      WHERE learner_reference = $1 AND exercise_id = $2`,
      [
        grade.learnerReference,
        grade.exerciseId,
        grade.score,
        grade.submissionId,
        grade.passed,
        ExerciseProgressStatus.PASSED,
      ],
    );
  }

  async refreshExerciseEnrollment(
    learnerReference: string,
    exerciseId: string,
  ) {
    const exercise = await this.courseRepo.manager.findOne(ExerciseEntity, {
      where: { id: exerciseId },
      relations: { module: { course: true } },
    });
    if (!exercise) return;

    await this.refreshEnrollment(
      learnerReference,
      exercise.module.course.learningPathId,
    );
  }

  private async refreshEnrollment(
    learnerReference: string,
    learningPathId: string,
  ) {
    const enrollment = await this.enrollmentRepo.findOneBy({
      learnerReference,
      learningPathId,
    });

    if (!enrollment || enrollment.status === EnrollmentStatus.DROPPED) return;

    enrollment.lastActivityAt = new Date();

    if (enrollment.status === EnrollmentStatus.ACTIVE) {
      const { percentage } = await this.learningPathProgress(
        learnerReference,
        learningPathId,
      );

      if (percentage === 100) {
        enrollment.status = EnrollmentStatus.COMPLETED;
        enrollment.completedAt = enrollment.lastActivityAt;
      }
    }

    await this.enrollmentRepo.save(enrollment);
  }

  private async moduleProgress(
    learnerReference: string,
    courseIds: string[],
  ): Promise<ModuleProgressRow[]> {
    if (!courseIds.length) return [];

    return this.courseRepo.manager.query<ModuleProgressRow[]>(
      `SELECT
        m.id AS "moduleId",
        m.course_id AS "courseId",
        m.title AS "title",
        (SELECT COUNT(*) FROM lessons l
          WHERE l.module_id = m.id)::int AS "totalLessons",
        (SELECT COUNT(*) FROM lessons l
          JOIN lesson_progress lp ON lp.lesson_id = l.id
          WHERE l.module_id = m.id
            AND lp.learner_reference = $1
            AND lp.status = $3)::int AS "completedLessons",
        (SELECT COUNT(*) FROM exercises e
          WHERE e.module_id = m.id AND e.status = $4)::int AS "totalExercises",
        (SELECT COUNT(*) FROM exercises e
          JOIN exercise_progress ep ON ep.exercise_id = e.id
          WHERE e.module_id = m.id
            AND e.status = $4
            AND ep.learner_reference = $1
            AND ep.status = $5)::int AS "passedExercises"
      FROM modules m
      WHERE m.course_id = ANY($2::uuid[])
      ORDER BY m.position, m.created_at`,
      [
        learnerReference,
        courseIds,
        LessonProgressStatus.COMPLETED,
        PublicationStatus.PUBLISHED,
        ExerciseProgressStatus.PASSED,
      ],
    );
  }

  private scopeToContent<
    T extends LessonProgressEntity | ExerciseProgressEntity,
  >(
    qb: SelectQueryBuilder<T>,
    alias: 'lesson' | 'exercise',
    query: GetProgressDto,
  ) {
    if (query.moduleId) {
      qb.andWhere(`${alias}.moduleId = :moduleId`, {
        moduleId: query.moduleId,
      });
    }

    if (query.courseId) {
      qb.innerJoin(`${alias}.module`, 'module').andWhere(
        'module.courseId = :courseId',
        { courseId: query.courseId },
      );
    }

    return qb;
  }
}
