import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, LessThan, Not, Repository } from 'typeorm';

import {
  AssessmentStatus,
  SubmissionFailureReason,
  SubmissionStatus,
} from '@/common/constants.common';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { logger } from '@/utils/logger';
import { AssessmentService } from '../assessment/assessment.service';
import { AssessmentError } from '../assessment/evaluation';
import { ExecutionJobsService } from '../execution-jobs/execution-jobs.service';
import { GradingError } from '../grading/grading';
import { ProgressService } from '../progress/progress.service';
import { transitionSubmission } from '../submissions/submission-lifecycle';

const STALE_AFTER_MS = 60_000;
const SWEEP_BATCH_SIZE = 50;

export interface FinalGrade {
  score: number;
  maxScore: number;
  passed: boolean;
  feedback: string | null;
  assessmentResultId: string;
}

export type GradedSubmission = Pick<
  SubmissionEntity,
  'id' | 'learnerReference' | 'exerciseId'
>;

type Outcome =
  { type: 'graded'; submission: GradedSubmission } | { type: 'settled' };

@Injectable()
export class SubmissionLifecycleService {
  constructor(
    @InjectRepository(SubmissionEntity)
    private readonly submissionRepo: Repository<SubmissionEntity>,

    private readonly executionJobs: ExecutionJobsService,

    private readonly assessmentService: AssessmentService,

    private readonly progressService: ProgressService,
  ) {}

  async handleExecutionResult(body: unknown) {
    const submissionId = await this.executionJobs.handleResult(body);
    if (!submissionId) return;

    await this.finalize(submissionId).catch((error: unknown) =>
      logger.error(error, {
        submissionId,
        action: 'assess an executed submission',
      }),
    );
  }

  async finalize(submissionId: string) {
    let outcome: Outcome;

    try {
      outcome = await this.submissionRepo.manager.transaction((manager) =>
        this.assessAndGrade(manager, submissionId),
      );
    } catch (error) {
      if (!(
        error instanceof AssessmentError || error instanceof GradingError
      )) {
        throw error;
      }

      logger.error(error, { submissionId, action: 'assess a submission' });
      await this.submissionRepo.manager.transaction((manager) =>
        transitionSubmission(manager, submissionId, SubmissionStatus.FAILED, {
          failureReason: SubmissionFailureReason.ASSESSMENT_ERROR,
        }),
      );
      return;
    }

    if (outcome.type === 'graded') {
      await this.refreshProgress(outcome.submission);
    }
  }

  async recordGrade(
    manager: EntityManager,
    submission: GradedSubmission,
    grade: FinalGrade,
  ) {
    const graded = await transitionSubmission(
      manager,
      submission.id,
      grade.passed ? SubmissionStatus.ACCEPTED : SubmissionStatus.REJECTED,
      {
        score: grade.score,
        maxScore: grade.maxScore,
        passed: grade.passed,
        feedback: grade.feedback,
        currentAssessmentResultId: grade.assessmentResultId,
      },
    );

    if (graded) {
      await this.progressService.recordExerciseResult(manager, {
        learnerReference: submission.learnerReference,
        exerciseId: submission.exerciseId,
        submissionId: submission.id,
        score: grade.score,
        passed: grade.passed,
      });
    }

    return graded;
  }

  refreshProgress(submission: GradedSubmission) {
    return this.progressService
      .refreshExerciseEnrollment(
        submission.learnerReference,
        submission.exerciseId,
      )
      .catch((error: unknown) =>
        logger.error(error, {
          submissionId: submission.id,
          action: 'refresh learning path progress',
        }),
      );
  }

  async sweep(now = new Date()) {
    const stale = await this.submissionRepo.find({
      select: { id: true },
      where: {
        status: In([SubmissionStatus.EXECUTED, SubmissionStatus.ASSESSING]),
        assessmentProfileVersionId: Not(IsNull()),
        updatedAt: LessThan(new Date(now.getTime() - STALE_AFTER_MS)),
      },
      order: { updatedAt: 'ASC' },
      take: SWEEP_BATCH_SIZE,
    });

    for (const { id } of stale) {
      await this.finalize(id).catch((error: unknown) =>
        logger.error(error, { submissionId: id, action: 'resume assessment' }),
      );
    }

    return { resumed: stale.length };
  }

  private async assessAndGrade(
    manager: EntityManager,
    submissionId: string,
  ): Promise<Outcome> {
    const submission = await manager.findOne(SubmissionEntity, {
      where: { id: submissionId },
      select: {
        id: true,
        status: true,
        learnerReference: true,
        exerciseId: true,
        assessmentProfileVersionId: true,
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (
      !submission?.assessmentProfileVersionId ||
      ![SubmissionStatus.EXECUTED, SubmissionStatus.ASSESSING].includes(
        submission.status,
      )
    ) {
      return { type: 'settled' };
    }

    await transitionSubmission(
      manager,
      submissionId,
      SubmissionStatus.ASSESSING,
    );
    const result = await this.assessmentService.assess(manager, submissionId);
    if (!result) return { type: 'settled' };

    if (result.status === AssessmentStatus.ERROR) {
      if (await this.executionJobs.retry(manager, submissionId)) {
        return { type: 'settled' };
      }

      await transitionSubmission(
        manager,
        submissionId,
        SubmissionStatus.FAILED,
        {
          failureReason: SubmissionFailureReason.PROVIDER_ERROR,
          currentAssessmentResultId: result.id,
        },
      );
      return { type: 'settled' };
    }

    if (result.status === AssessmentStatus.AWAITING_REVIEW) {
      await transitionSubmission(
        manager,
        submissionId,
        SubmissionStatus.AWAITING_REVIEW,
        {
          maxScore: result.maxScore,
          currentAssessmentResultId: result.id,
        },
      );
      return { type: 'settled' };
    }

    await this.recordGrade(manager, submission, {
      score: result.score!,
      maxScore: result.maxScore,
      passed: result.passed!,
      feedback: null,
      assessmentResultId: result.id,
    });
    return { type: 'graded', submission };
  }
}
