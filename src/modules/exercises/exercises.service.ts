import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository, SelectQueryBuilder } from 'typeorm';

import {
  ExerciseProgressStatus,
  ExerciseVisibility,
  Permission,
  PublicationStatus,
} from '@/common/constants.common';
import {
  AssessmentProfileEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import {
  ExerciseEntity,
  ExerciseFileEntity,
  ExerciseLanguageEntity,
} from '@/database/models/exercises.models';
import { LessonEntity } from '@/database/models/lessons.models';
import { ExerciseProgressEntity } from '@/database/models/progress.models';
import { PaginatedResult, paginate } from '@/helpers/pagination.helper';
import { hasPermission } from '@/helpers/permission.helper';
import { findOneOrFail } from '@/helpers/repository.helper';
import type { AuthUser } from '@/types/auth';
import {
  assessmentRulesErrors,
  profileRules,
  resolveAssessmentRules,
  resolveAssessmentSettings,
} from '../assessment-profiles/assessment-rules';
import { CreateExerciseDto } from './dto/create-exercise.dto';
import {
  CreateExerciseFileDto,
  UpdateExerciseFileDto,
} from './dto/exercise-file.dto';
import {
  CreateExerciseLanguageDto,
  UpdateExerciseLanguageDto,
} from './dto/exercise-language.dto';
import {
  ExerciseProgressFilter,
  ExerciseSort,
  GetExercisesDto,
} from './dto/get-exercises.dto';
import { UpdateExerciseDto } from './dto/update-exercise.dto';

const LEARNER_VISIBLE =
  'exercise.status = :visibleStatus AND exercise.visibility = :visibleTo';
const LEARNER_VISIBLE_PARAMS = {
  visibleStatus: PublicationStatus.PUBLISHED,
  visibleTo: ExerciseVisibility.PUBLIC,
};

export interface ExerciseLanguageSummary {
  id: string;
  executionProfileId: string;
  isDefault: boolean;
  language: string;
  languageVersion: string | null;
}

export type ExerciseListItem = Omit<ExerciseEntity, 'languages'> & {
  languages: ExerciseLanguageSummary[];
  progress: {
    status: ExerciseProgressStatus;
    attempts: number;
    bestScore: number | null;
  } | null;
};

@Injectable()
export class ExercisesService {
  constructor(
    @InjectRepository(ExerciseEntity)
    private readonly exerciseRepo: Repository<ExerciseEntity>,

    @InjectRepository(ExerciseFileEntity)
    private readonly fileRepo: Repository<ExerciseFileEntity>,

    @InjectRepository(ExerciseLanguageEntity)
    private readonly languageRepo: Repository<ExerciseLanguageEntity>,

    @InjectRepository(LessonEntity)
    private readonly lessonRepo: Repository<LessonEntity>,

    @InjectRepository(AssessmentProfileEntity)
    private readonly assessmentProfileRepo: Repository<AssessmentProfileEntity>,

    @InjectRepository(TestCaseEntity)
    private readonly testCaseRepo: Repository<TestCaseEntity>,
  ) {}

  async create(dto: CreateExerciseDto) {
    const exercise = this.exerciseRepo.create(dto);

    await this.assertLessonInModule(exercise);
    await this.assertAssessmentOverrides(exercise);

    return this.exerciseRepo.save(exercise);
  }

  async findAll(
    query: GetExercisesDto,
    user: AuthUser,
  ): Promise<PaginatedResult<ExerciseListItem>> {
    const qb = this.exerciseRepo
      .createQueryBuilder('exercise')
      .innerJoin('exercise.module', 'module')
      .innerJoin('module.course', 'course')
      .innerJoin('course.learningPath', 'learningPath')
      .addSelect([
        'module.id',
        'module.title',
        'module.position',
        'module.courseId',
        'course.id',
        'course.title',
        'course.position',
        'course.learningPathId',
        'learningPath.id',
        'learningPath.title',
      ]);

    if (!hasPermission(user, Permission.ACADEMY)) {
      qb.andWhere(LEARNER_VISIBLE, LEARNER_VISIBLE_PARAMS);
    }

    if (query.learningPathId) {
      qb.andWhere('course.learningPathId = :learningPathId', {
        learningPathId: query.learningPathId,
      });
    }
    if (query.courseId) {
      qb.andWhere('module.courseId = :courseId', { courseId: query.courseId });
    }
    if (query.moduleId) {
      qb.andWhere('exercise.moduleId = :moduleId', {
        moduleId: query.moduleId,
      });
    }
    if (query.lessonId) {
      qb.andWhere('exercise.lessonId = :lessonId', {
        lessonId: query.lessonId,
      });
    }
    if (query.status) {
      qb.andWhere('exercise.status = :status', { status: query.status });
    }
    if (query.difficulty) {
      qb.andWhere('exercise.difficulty = :difficulty', {
        difficulty: query.difficulty,
      });
    }
    if (query.exerciseType) {
      qb.andWhere('exercise.exerciseType = :exerciseType', {
        exerciseType: query.exerciseType,
      });
    }
    if (query.visibility) {
      qb.andWhere('exercise.visibility = :visibility', {
        visibility: query.visibility,
      });
    }
    if (query.search) {
      qb.andWhere('exercise.title ILIKE :search', {
        search: `%${query.search}%`,
      });
    }
    if (query.language?.length) {
      qb.andWhere(
        `EXISTS (
          SELECT 1 FROM exercise_languages el
          JOIN execution_profiles ep ON ep.id = el.execution_profile_id
          WHERE el.exercise_id = exercise.id AND lower(ep.language) IN (:...languages)
        )`,
        { languages: query.language },
      );
    }
    if (query.progress) {
      this.filterByProgress(qb, query.progress, user.id);
    }
    if (query.sort === ExerciseSort.CURRICULUM) {
      qb.orderBy('learningPath.title', 'ASC')
        .addOrderBy('learningPath.id', 'ASC')
        .addOrderBy('course.position', 'ASC')
        .addOrderBy('course.id', 'ASC')
        .addOrderBy('module.position', 'ASC')
        .addOrderBy('module.id', 'ASC')
        .addOrderBy('exercise.position', 'ASC')
        .addOrderBy('exercise.createdAt', 'ASC')
        .addOrderBy('exercise.id', 'ASC');
    }

    const page = await paginate(qb, query);

    return { ...page, items: await this.withSummaries(page.items, user.id) };
  }

  /** Distinct languages across the exercises the caller can see. */
  async findLanguages(user: AuthUser) {
    const qb = this.languageRepo
      .createQueryBuilder('language')
      .innerJoin('language.executionProfile', 'profile')
      .innerJoin('language.exercise', 'exercise')
      .select('lower(profile.language)', 'language')
      .addSelect('COUNT(DISTINCT exercise.id)::int', 'exerciseCount')
      .groupBy('lower(profile.language)')
      .orderBy('lower(profile.language)', 'ASC');

    if (!hasPermission(user, Permission.ACADEMY)) {
      qb.where(LEARNER_VISIBLE, LEARNER_VISIBLE_PARAMS);
    }

    return qb.getRawMany<{ language: string; exerciseCount: number }>();
  }

  async findOne(id: string, user: AuthUser) {
    const qb = this.detailQuery(id);

    if (!hasPermission(user, Permission.ACADEMY)) {
      qb.andWhere(LEARNER_VISIBLE, LEARNER_VISIBLE_PARAMS);
    }

    const exercise = await qb.getOne();

    if (!exercise) throw new NotFoundException('Exercise not found');

    return exercise;
  }

  /** The exercise with its languages and files, whatever its visibility. */
  async findDetail(id: string) {
    const exercise = await this.detailQuery(id).getOne();

    if (!exercise) throw new NotFoundException('Exercise not found');

    return exercise;
  }

  private detailQuery(id: string) {
    return this.exerciseRepo
      .createQueryBuilder('exercise')
      .leftJoinAndSelect('exercise.languages', 'language')
      .leftJoin('language.executionProfile', 'profile')
      .addSelect([
        'profile.id',
        'profile.name',
        'profile.runtimeType',
        'profile.language',
        'profile.languageVersion',
        'profile.executionMode',
        'profile.entryPoint',
      ])
      .leftJoinAndSelect('exercise.files', 'file')
      .where('exercise.id = :id', { id })
      .orderBy('language.position', 'ASC')
      .addOrderBy('language.createdAt', 'ASC')
      .addOrderBy('file.filePath', 'ASC');
  }

  async update(id: string, dto: UpdateExerciseDto) {
    const exercise = this.exerciseRepo.merge(await this.findById(id), dto);

    if (dto.assessmentOverrides) {
      exercise.assessmentOverrides = dto.assessmentOverrides;
    }

    await this.assertLessonInModule(exercise);
    await this.assertAssessmentOverrides(exercise);

    return this.exerciseRepo.save(exercise);
  }

  async findTestCases(id: string, user: AuthUser) {
    const qb = this.exerciseRepo
      .createQueryBuilder('exercise')
      .select(['exercise.id', 'exercise.assessmentProfileId'])
      .where('exercise.id = :id', { id });

    if (!hasPermission(user, Permission.ACADEMY)) {
      qb.andWhere(LEARNER_VISIBLE, LEARNER_VISIBLE_PARAMS);
    }

    const exercise = await qb.getOne();
    if (!exercise) throw new NotFoundException('Exercise not found');
    if (!exercise.assessmentProfileId) return { testCases: [], hiddenCount: 0 };

    const testCases = await this.testCaseRepo.find({
      where: {
        assessmentProfileId: exercise.assessmentProfileId,
        isEnabled: true,
      },
      order: { position: 'ASC', createdAt: 'ASC' },
    });
    const visible = testCases.filter((testCase) => !testCase.isHidden);

    return {
      testCases: visible.map((testCase) => ({
        id: testCase.id,
        title: testCase.title,
        description: testCase.description,
        testType: testCase.testType,
        input: testCase.input,
        expectedOutput: testCase.expectedOutput,
        invocation: testCase.invocation,
        expectedResult: testCase.expectedResult,
        weight: testCase.weight,
        position: testCase.position,
      })),
      hiddenCount: testCases.length - visible.length,
    };
  }

  async findAssessment(id: string) {
    const exercise = await this.findById(id);
    const overrides = exercise.assessmentOverrides ?? {};

    if (!exercise.assessmentProfileId) {
      return { assessmentProfile: null, overrides, settings: null };
    }

    const profile = await findOneOrFail(
      this.assessmentProfileRepo,
      { where: { id: exercise.assessmentProfileId } },
      'Assessment profile',
    );

    return {
      assessmentProfile: { id: profile.id, name: profile.name },
      overrides,
      settings: resolveAssessmentSettings(
        profileRules(profile),
        overrides,
        exercise.maxScore,
      ),
    };
  }

  async remove(id: string) {
    const exercise = await this.findById(id);

    await this.exerciseRepo.remove(exercise);
  }

  addLanguage(exerciseId: string, dto: CreateExerciseLanguageDto) {
    return this.withLockedExercise(exerciseId, async (manager) => {
      const hasLanguages = await manager.existsBy(ExerciseLanguageEntity, {
        exerciseId,
      });
      const isDefault = dto.isDefault ?? !hasLanguages;

      if (isDefault) await this.clearDefaultLanguage(manager, exerciseId);

      return manager.save(
        manager.create(ExerciseLanguageEntity, {
          ...dto,
          exerciseId,
          isDefault,
        }),
      );
    });
  }

  updateLanguage(
    exerciseId: string,
    languageId: string,
    dto: UpdateExerciseLanguageDto,
  ) {
    return this.withLockedExercise(exerciseId, async (manager) => {
      const language = await this.findLanguage(manager, exerciseId, languageId);

      if (dto.isDefault === false && language.isDefault) {
        throw new BadRequestException(
          'Set another language as the default instead',
        );
      }
      if (dto.isDefault && !language.isDefault) {
        await this.clearDefaultLanguage(manager, exerciseId);
      }

      return manager.save(manager.merge(ExerciseLanguageEntity, language, dto));
    });
  }

  removeLanguage(exerciseId: string, languageId: string) {
    return this.withLockedExercise(exerciseId, async (manager) => {
      const language = await this.findLanguage(manager, exerciseId, languageId);

      await manager.remove(language);

      if (!language.isDefault) return;

      const next = await manager.findOne(ExerciseLanguageEntity, {
        where: { exerciseId },
        order: { position: 'ASC', createdAt: 'ASC' },
      });

      if (next) {
        next.isDefault = true;
        await manager.save(next);
      }
    });
  }

  async addFile(exerciseId: string, dto: CreateExerciseFileDto) {
    await this.findById(exerciseId);
    await this.assertLanguageInExercise(exerciseId, dto.exerciseLanguageId);

    return this.fileRepo.save(this.fileRepo.create({ ...dto, exerciseId }));
  }

  async updateFile(
    exerciseId: string,
    fileId: string,
    dto: UpdateExerciseFileDto,
  ) {
    const file = await this.findFile(exerciseId, fileId);

    await this.assertLanguageInExercise(exerciseId, dto.exerciseLanguageId);

    return this.fileRepo.save(this.fileRepo.merge(file, dto));
  }

  async removeFile(exerciseId: string, fileId: string) {
    const file = await this.findFile(exerciseId, fileId);

    await this.fileRepo.remove(file);
  }

  findById(id: string) {
    return findOneOrFail(this.exerciseRepo, { where: { id } }, 'Exercise');
  }

  private findFile(exerciseId: string, id: string) {
    return findOneOrFail(
      this.fileRepo,
      { where: { id, exerciseId } },
      'Exercise file',
    );
  }

  private filterByProgress(
    qb: SelectQueryBuilder<ExerciseEntity>,
    progress: ExerciseProgressFilter,
    learnerReference: string,
  ) {
    const own = `SELECT 1 FROM exercise_progress xp
      WHERE xp.exercise_id = exercise.id
        AND xp.learner_reference = :learnerReference`;

    if (progress === ExerciseProgressFilter.NOT_STARTED) {
      qb.andWhere(`NOT EXISTS (${own})`, { learnerReference });
      return;
    }

    qb.andWhere(`EXISTS (${own} AND xp.status = :progressStatus)`, {
      learnerReference,
      progressStatus:
        progress === ExerciseProgressFilter.PASSED
          ? ExerciseProgressStatus.PASSED
          : ExerciseProgressStatus.ATTEMPTED,
    });
  }

  /** Adds each exercise's languages and the learner's own progress, two queries per page. */
  private async withSummaries(
    exercises: ExerciseEntity[],
    learnerReference: string,
  ): Promise<ExerciseListItem[]> {
    if (!exercises.length) return [];

    const exerciseIds = exercises.map((exercise) => exercise.id);
    const [languages, progress] = await Promise.all([
      this.languageRepo
        .createQueryBuilder('language')
        .innerJoin('language.executionProfile', 'profile')
        .select([
          'language.id AS "id"',
          'language.exerciseId AS "exerciseId"',
          'language.executionProfileId AS "executionProfileId"',
          'language.isDefault AS "isDefault"',
          'profile.language AS "language"',
          'profile.languageVersion AS "languageVersion"',
        ])
        .where('language.exerciseId IN (:...exerciseIds)', { exerciseIds })
        .orderBy('language.position', 'ASC')
        .addOrderBy('language.createdAt', 'ASC')
        .getRawMany<ExerciseLanguageSummary & { exerciseId: string }>(),
      this.exerciseRepo.manager.find(ExerciseProgressEntity, {
        where: { learnerReference, exerciseId: In(exerciseIds) },
      }),
    ]);

    const languagesByExercise = new Map<string, ExerciseLanguageSummary[]>();
    for (const { exerciseId, ...language } of languages) {
      const list = languagesByExercise.get(exerciseId) ?? [];
      list.push(language);
      languagesByExercise.set(exerciseId, list);
    }
    const progressByExercise = new Map(
      progress.map((row) => [row.exerciseId, row]),
    );

    return exercises.map((exercise) => {
      const row = progressByExercise.get(exercise.id);

      return Object.assign(exercise, {
        languages: languagesByExercise.get(exercise.id) ?? [],
        progress: row
          ? {
              status: row.status,
              attempts: row.attempts,
              bestScore: row.bestScore,
            }
          : null,
      });
    });
  }

  private withLockedExercise<T>(
    exerciseId: string,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return this.exerciseRepo.manager.transaction(async (manager) => {
      const exercise = await manager.findOne(ExerciseEntity, {
        where: { id: exerciseId },
        lock: { mode: 'pessimistic_write' },
      });

      if (!exercise) throw new NotFoundException('Exercise not found');

      return work(manager);
    });
  }

  private async findLanguage(
    manager: EntityManager,
    exerciseId: string,
    id: string,
  ) {
    const language = await manager.findOneBy(ExerciseLanguageEntity, {
      id,
      exerciseId,
    });

    if (!language) throw new NotFoundException('Exercise language not found');

    return language;
  }

  private clearDefaultLanguage(manager: EntityManager, exerciseId: string) {
    return manager.update(
      ExerciseLanguageEntity,
      { exerciseId, isDefault: true },
      { isDefault: false },
    );
  }

  private async assertLanguageInExercise(
    exerciseId: string,
    exerciseLanguageId?: string | null,
  ) {
    if (!exerciseLanguageId) return;

    const belongs = await this.languageRepo.existsBy({
      id: exerciseLanguageId,
      exerciseId,
    });

    if (!belongs) {
      throw new BadRequestException(
        'The language must belong to the same exercise as the file',
      );
    }
  }

  private async assertAssessmentOverrides(exercise: ExerciseEntity) {
    const overrides = exercise.assessmentOverrides ?? {};

    if (!exercise.assessmentProfileId) {
      if (Object.keys(overrides).length) {
        throw new BadRequestException(
          'assessmentOverrides need an assessment profile',
        );
      }
      return;
    }

    const profile = await findOneOrFail(
      this.assessmentProfileRepo,
      { where: { id: exercise.assessmentProfileId } },
      'Assessment profile',
    );
    const errors = assessmentRulesErrors(
      resolveAssessmentRules(profileRules(profile), overrides),
    );

    if (errors.length) throw new BadRequestException(errors);
  }

  private async assertLessonInModule(exercise: ExerciseEntity) {
    if (!exercise.lessonId) return;

    const belongs = await this.lessonRepo.existsBy({
      id: exercise.lessonId,
      moduleId: exercise.moduleId,
    });

    if (!belongs) {
      throw new BadRequestException(
        'The lesson must belong to the same module as the exercise',
      );
    }
  }
}
