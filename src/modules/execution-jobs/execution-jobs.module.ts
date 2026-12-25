import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { ExecutionJobEntity } from '@/database/models/execution.models';
import {
  EXECUTION_JOB_SETTINGS,
  loadExecutionJobSettings,
} from './execution-jobs.config';
import { ExecutionJobsService } from './execution-jobs.service';

@Module({
  imports: [TypeOrmModule.forFeature([ExecutionJobEntity])],
  providers: [
    {
      provide: EXECUTION_JOB_SETTINGS,
      inject: [ConfigService],
      useFactory: loadExecutionJobSettings,
    },
    ExecutionJobsService,
  ],
  exports: [ExecutionJobsService],
})
export class ExecutionJobsModule {}
