import { Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { ExecutionJobStatus } from '@/common/constants.common';
import { AssessmentProfileVersionEntity } from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { evaluateAssessment } from './evaluation';

@Injectable()
export class AssessmentService {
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
