import { Module } from '@nestjs/common';

import { ContestsModule } from '../contests/contests.module';
import { ExecutionJobsModule } from '../execution-jobs/execution-jobs.module';
import { FilesModule } from '../files/files.module';
import { SubmissionLifecycleModule } from '../submission-lifecycle/submission-lifecycle.module';
import { JobsService } from './jobs.service';

@Module({
  imports: [
    FilesModule,
    ExecutionJobsModule,
    SubmissionLifecycleModule,
    ContestsModule,
  ],
  providers: [JobsService],
})
export class JobsModule {}
