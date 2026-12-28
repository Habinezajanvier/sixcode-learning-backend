import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { logger } from '@/utils/logger';
import { ContestsService } from '../contests/contests.service';
import { ExecutionJobsService } from '../execution-jobs/execution-jobs.service';
import { FileMigrationService } from '../files/file-migration.service';
import { FilesService } from '../files/files.service';
import { RabbitMqService } from '../messaging/rabbitmq.service';
import { SubmissionLifecycleService } from '../submission-lifecycle/submission-lifecycle.service';

@Injectable()
export class JobsService {
  constructor(
    private readonly filesService: FilesService,
    private readonly fileMigrationService: FileMigrationService,
    private readonly executionJobsService: ExecutionJobsService,
    private readonly submissionLifecycleService: SubmissionLifecycleService,
    private readonly contestsService: ContestsService,
    private readonly rabbitMq: RabbitMqService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async advanceContests(): Promise<void> {
    await this.contestsService.advance();
  }

  @Cron(CronExpression.EVERY_30_SECONDS)
  async sweepExecutionJobs(): Promise<void> {
    await this.executionJobsService.sweep();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async resumeStaleAssessments(): Promise<void> {
    await this.submissionLifecycleService.sweep();
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExecutionOutput(): Promise<void> {
    await this.executionJobsService.purgeOutput();
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async checkDeadLetters(): Promise<void> {
    await this.rabbitMq.checkDeadLetters().catch((error: unknown) =>
      logger.warn('Could not check the dead-letter queues', {
        error: error instanceof Error ? error.message : String(error),
      }),
    );
  }

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpiredFiles(): Promise<void> {
    await this.filesService.purgeExpired();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processFileStorageMigrations(): Promise<void> {
    await this.fileMigrationService.processDue();
  }
}
