import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExecutionJobEntity } from '@/database/models/execution.models';
import {
  EXECUTION_JOB_SETTINGS,
  loadExecutionJobSettings,
} from './execution-jobs.config';
import { ExecutionJobsService } from './execution-jobs.service';
import { ExecutionResultsConsumer } from './execution-results.consumer';

@Module({
  imports: [TypeOrmModule.forFeature([ExecutionJobEntity])],
  providers: [
    {
      provide: EXECUTION_JOB_SETTINGS,
      inject: [ConfigService],
      useFactory: loadExecutionJobSettings,
    },
    ExecutionJobsService,
    ExecutionResultsConsumer,
  ],
  exports: [ExecutionJobsService],
})
export class ExecutionJobsModule {}
