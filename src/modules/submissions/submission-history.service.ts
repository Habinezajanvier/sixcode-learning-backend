import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ContestSubmissionEntity } from '@/database/models/contests.models';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { paginate } from '@/helpers/pagination.helper';
import { AssessmentService } from '../assessment/assessment.service';
import { GetLearnerSubmissionsDto } from './dto/get-learner-submissions.dto';
import { GetSubmissionsDto } from './dto/get-submissions.dto';

const LEARNER_FIELDS = [
  'submission.id',
  'submission.exerciseId',
  'submission.context',
  'submission.attemptNumber',
  'submission.status',
  'submission.score',
  'submission.maxScore',
  'submission.passed',
  'submission.submittedAt',
  'submission.completedAt',
  'submission.createdAt',
  'submission.updatedAt',
];

const REVIEWER_FIELDS = [
  ...LEARNER_FIELDS,
  'submission.learnerReference',
  'submission.failureReason',
];

const LANGUAGE_FIELDS = [
  'profile.id',
  'profile.language',
  'profile.languageVersion',
];

@Injectable()
export class SubmissionHistoryService {
  constructor(
    @InjectRepository(SubmissionEntity)
    private readonly submissionRepo: Repository<SubmissionEntity>,

    private readonly assessmentService: AssessmentService,
  ) {}

  findAll(learnerReference: string, query: GetSubmissionsDto) {
    return this.list(LEARNER_FIELDS, query, learnerReference);
  }

  async findOne(learnerReference: string, id: string) {
    const submission = await this.detail(id, LEARNER_FIELDS, learnerReference);

    return {
      ...submission,
      ...(await this.context(id)),
      assessment: await this.assessmentService.feedback(
        this.submissionRepo.manager,
        id,
      ),
    };
  }

  async results(learnerReference: string, id: string) {
    await this.assertExists(id, learnerReference);

    return this.assessmentService.history(this.submissionRepo.manager, id);
  }

  async result(learnerReference: string, id: string, resultId: string) {
    await this.assertExists(id, learnerReference);

    return this.assessmentService.feedback(
      this.submissionRepo.manager,
      id,
      resultId,
    );
  }

  findAnyone(query: GetLearnerSubmissionsDto) {
    return this.list(REVIEWER_FIELDS, query, query.learnerReference);
  }

  async reviewerView(id: string) {
    const submission = await this.detail(id, REVIEWER_FIELDS);
    const { manager } = this.submissionRepo;
    const results = await this.assessmentService.history(manager, id, true);
    const shown =
      results.find((result) => result.current) ?? results.at(-1) ?? null;

    return {
      ...submission,
      ...(await this.context(id)),
      assessment: shown
        ? await this.assessmentService.reviewerView(manager, shown.id)
        : null,
      results,
    };
  }

  async reviewerResult(id: string, resultId: string) {
    await this.assertExists(id);

    return this.assessmentService.reviewerView(
      this.submissionRepo.manager,
      resultId,
      id,
    );
  }

  private list(
    fields: string[],
    query: GetSubmissionsDto,
    learnerReference?: string,
  ) {
    const qb = this.submissionRepo
      .createQueryBuilder('submission')
      .select(fields)
      .leftJoin('submission.executionProfile', 'profile')
      .addSelect(LANGUAGE_FIELDS)
      .innerJoin('submission.exercise', 'exercise')
      .addSelect(['exercise.id', 'exercise.title']);

    if (learnerReference) {
      qb.andWhere('submission.learnerReference = :learnerReference', {
        learnerReference,
      });
    }
    if (query.exerciseId) {
      qb.andWhere('submission.exerciseId = :exerciseId', {
        exerciseId: query.exerciseId,
      });
    }
    if (query.status) {
      qb.andWhere('submission.status = :status', { status: query.status });
    }
    if (query.context) {
      qb.andWhere('submission.context = :context', { context: query.context });
    }
    if (query.passed !== undefined) {
      qb.andWhere('submission.passed = :passed', { passed: query.passed });
    }
    if (query.from) {
      qb.andWhere('submission.submittedAt >= :from', { from: query.from });
    }
    if (query.to) {
      qb.andWhere('submission.submittedAt < :to', { to: query.to });
    }

    return paginate(qb, query, 'submittedAt');
  }

  private async detail(
    id: string,
    fields: string[],
    learnerReference?: string,
  ) {
    const qb = this.submissionRepo
      .createQueryBuilder('submission')
      .select([...fields, 'submission.sourceSnapshot', 'submission.feedback'])
      .leftJoin('submission.executionProfile', 'profile')
      .addSelect(LANGUAGE_FIELDS)
      .where('submission.id = :id', { id });

    if (learnerReference) {
      qb.andWhere('submission.learnerReference = :learnerReference', {
        learnerReference,
      });
    }

    const submission = await qb.getOne();
    if (!submission) throw new NotFoundException('Submission not found');

    return submission;
  }

  private async assertExists(id: string, learnerReference?: string) {
    const exists = await this.submissionRepo.existsBy({
      id,
      ...(learnerReference && { learnerReference }),
    });
    if (!exists) throw new NotFoundException('Submission not found');
  }

  private async context(id: string) {
    const { manager } = this.submissionRepo;
    const [job, contest] = await Promise.all([
      manager.findOne(ExecutionJobEntity, {
        where: { submissionId: id },
        select: { id: true, status: true, startedAt: true, completedAt: true },
        order: { attempt: 'DESC' },
      }),
      manager.findOne(ContestSubmissionEntity, {
        where: { submissionId: id },
        select: {
          id: true,
          contestId: true,
          contestExerciseId: true,
          attemptNumber: true,
          isLate: true,
          status: true,
        },
      }),
    ]);

    return {
      execution: job
        ? {
            status: job.status,
            startedAt: job.startedAt,
            completedAt: job.completedAt,
          }
        : null,
      contest: contest
        ? {
            contestId: contest.contestId,
            contestExerciseId: contest.contestExerciseId,
            attemptNumber: contest.attemptNumber,
            isLate: contest.isLate,
            status: contest.status,
          }
        : null,
    };
  }
}
