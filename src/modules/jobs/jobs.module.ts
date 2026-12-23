import { Module } from '@nestjs/common';

import { ExecutionJobsModule } from '../execution-jobs/execution-jobs.module';
import { FilesModule } from '../files/files.module';
import { JobsService } from './jobs.service';

@Module({
  imports: [FilesModule, ExecutionJobsModule],
  providers: [JobsService],
})
export class JobsModule {}
