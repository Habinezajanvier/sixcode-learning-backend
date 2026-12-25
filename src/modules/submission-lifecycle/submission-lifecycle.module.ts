import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentModule } from '../assessment/assessment.module';
import { ExecutionJobsModule } from '../execution-jobs/execution-jobs.module';
import { ProgressModule } from '../progress/progress.module';
import { ExecutionResultsConsumer } from './execution-results.consumer';
import { SubmissionLifecycleService } from './submission-lifecycle.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SubmissionEntity]),
    ExecutionJobsModule,
    AssessmentModule,
    ProgressModule,
  ],
  providers: [SubmissionLifecycleService, ExecutionResultsConsumer],
  exports: [SubmissionLifecycleService],
})
export class SubmissionLifecycleModule {}
