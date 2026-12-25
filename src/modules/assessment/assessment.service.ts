import { Injectable, NotFoundException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';

import {
  AssessmentStatus,
  ExecutionJobStatus,
  FeedbackVisibility,
  ReviewStatus,
} from '@/common/constants.common';
import type { AssessmentSettings } from '@/database/models/assessment.models';
import {
  AssessmentProfileVersionEntity,
  AssessmentResultEntity,
  TestCaseResultEntity,
} from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { gradeAssessment } from '../grading/grading';
import { isPassing, scorePercentage } from '../grading/score';
import { evaluateAssessment } from './evaluation';
import { assessmentFeedback, type ReviewedGrade } from './feedback';

@Injectable()
export class AssessmentService {
  async assess(manager: EntityManager, submissionId: string) {
    const submission = await manager.findOne(SubmissionEntity, {
      where: { id: submissionId },
      select: {
        id: true,
        assessmentSettings: true,
        assessmentProfileVersionId: true,
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (!submission) throw new NotFoundException('Submission not found');

    const existing = await manager.findOne(AssessmentResultEntity, {
      where: { submissionId },
      relations: { testCaseResults: true },
      order: { createdAt: 'DESC', testCaseResults: { position: 'ASC' } },
    });
    if (existing && existing.status !== AssessmentStatus.ERROR) return existing;

    const evaluation = await this.evaluate(manager, submissionId);
    if (!evaluation) return null;

    const settings = submission.assessmentSettings!;
    const grade = gradeAssessment(evaluation, settings);
    const result = await manager.save(
      manager.create(AssessmentResultEntity, {
        submissionId,
        assessmentProfileVersionId: submission.assessmentProfileVersionId!,
        status: grade.status,
        gradingStrategy: settings.gradingStrategy,
        score: grade.score,
        maxScore: grade.maxScore,
        percentage: grade.percentage,
        passed: grade.passed,
        totalTests: evaluation.totalTests,
        passedTests: evaluation.passedTests,
        failedTests: evaluation.failedTests,
        skippedTests: evaluation.skippedTests,
        erroredTests: evaluation.erroredTests,
        failureReason: evaluation.failureReason,
        completedAt:
          grade.status === AssessmentStatus.AWAITING_REVIEW ? null : new Date(),
      }),
    );

    result.testCaseResults = await manager.save(
      evaluation.outcomes.map((outcome, index) =>
        manager.create(TestCaseResultEntity, {
          assessmentResultId: result.id,
          testCaseId: outcome.testCaseId,
          position: outcome.position,
          status: outcome.status,
          failureReason: outcome.failureReason,
          marksAwarded: grade.tests[index].marksAwarded,
          maxMarks: grade.tests[index].maxMarks,
          isHidden: outcome.isHidden,
          actualResult: outcome.actualResult,
          execution: outcome.execution,
          message: outcome.message,
        }),
      ),
    );

    if (grade.status === AssessmentStatus.AWAITING_REVIEW) {
      await manager.save(
        manager.create(ManualReviewEntity, {
          submissionId,
          assessmentResultId: result.id,
          maxScore: grade.maxScore,
        }),
      );
    }

    return result;
  }

  async evaluate(manager: EntityManager, submissionId: string) {
    const submission = await manager.findOne(SubmissionEntity, {
      where: { id: submissionId },
      select: {
        id: true,
        assessmentSettings: true,
        assessmentProfileVersionId: true,
      },
    });

    if (!submission) throw new NotFoundException('Submission not found');
    if (
      !submission.assessmentSettings ||
      !submission.assessmentProfileVersionId
    ) {
      return null;
    }

    const version = await manager.findOneByOrFail(
      AssessmentProfileVersionEntity,
      { id: submission.assessmentProfileVersionId },
    );
    const { job, runs } = await this.latestExecution(manager, submissionId);

    return evaluateAssessment({
      settings: submission.assessmentSettings,
      testCases: version.snapshot.testCases,
      runs,
      timeBudgetExhausted: job?.timeBudgetExhausted ?? false,
    });
  }

  async feedback(manager: EntityManager, submissionId: string) {
    const submission = await manager.findOne(SubmissionEntity, {
      where: { id: submissionId },
      select: {
        id: true,
        assessmentSettings: true,
        currentAssessmentResultId: true,
      },
    });
    if (!submission) throw new NotFoundException('Submission not found');

    const result = await manager.findOne(AssessmentResultEntity, {
      where: submission.currentAssessmentResultId
        ? { id: submission.currentAssessmentResultId }
        : { submissionId },
      relations: { testCaseResults: true },
      order: { createdAt: 'DESC', testCaseResults: { position: 'ASC' } },
    });
    if (!result) return null;

    const settings = submission.assessmentSettings;
    const review = await manager.findOneBy(ManualReviewEntity, {
      assessmentResultId: result.id,
      status: In([ReviewStatus.COMPLETED, ReviewStatus.CANCELLED]),
    });

    return assessmentFeedback({
      ...(await this.evidence(manager, result)),
      visibility: settings?.feedbackVisibility ?? FeedbackVisibility.SUMMARY,
      review:
        review && settings ? reviewedGrade(review, result, settings) : null,
    });
  }

  async reviewerView(manager: EntityManager, assessmentResultId: string) {
    const result = await manager.findOneOrFail(AssessmentResultEntity, {
      where: { id: assessmentResultId },
      relations: { testCaseResults: true },
      order: { testCaseResults: { position: 'ASC' } },
    });

    return assessmentFeedback({
      ...(await this.evidence(manager, result)),
      visibility: FeedbackVisibility.DETAILED,
      reviewer: true,
    });
  }

  private async evidence(
    manager: EntityManager,
    result: AssessmentResultEntity,
  ) {
    const version = await manager.findOneByOrFail(
      AssessmentProfileVersionEntity,
      { id: result.assessmentProfileVersionId },
    );

    return {
      result,
      testCases: version.snapshot.testCases,
      runs: (await this.latestExecution(manager, result.submissionId)).runs,
    };
  }

  private async latestExecution(manager: EntityManager, submissionId: string) {
    const job = await manager.findOne(ExecutionJobEntity, {
      where: { submissionId, status: ExecutionJobStatus.SUCCEEDED },
      order: { attempt: 'DESC' },
    });
    const runs = job
      ? await manager.find(ExecutionRunEntity, {
          where: { executionJobId: job.id },
          order: { position: 'ASC' },
        })
      : [];

    return { job, runs };
  }
}

function reviewedGrade(
  review: ManualReviewEntity,
  result: AssessmentResultEntity,
  settings: AssessmentSettings,
): ReviewedGrade {
  if (review.status === ReviewStatus.CANCELLED) {
    return {
      score: result.score!,
      percentage: result.percentage!,
      passed: result.passed!,
      comments: null,
      reviewedAt: review.reviewedAt,
      automatic: true,
    };
  }

  const percentage = scorePercentage(review.awardedScore!, review.maxScore);

  return {
    score: review.awardedScore!,
    percentage,
    passed: isPassing(percentage, settings.passingPercentage),
    comments: review.comments,
    reviewedAt: review.reviewedAt,
    automatic: false,
  };
}
