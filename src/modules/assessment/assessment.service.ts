import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  AssessmentStatus,
  ExecutionJobStatus,
} from '@/common/constants.common';
import {
  AssessmentProfileVersionEntity,
  AssessmentResultEntity,
  TestCaseResultEntity,
} from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { gradeAssessment } from '../grading/grading';
import { evaluateAssessment } from './evaluation';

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

    return evaluateAssessment({
      settings: submission.assessmentSettings,
      testCases: version.snapshot.testCases,
      runs,
    });
  }
}
