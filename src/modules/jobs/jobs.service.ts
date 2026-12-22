import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';

import { FileMigrationService } from '../files/file-migration.service';
import { FilesService } from '../files/files.service';

@Injectable()
export class JobsService {
  constructor(
    private readonly filesService: FilesService,
    private readonly fileMigrationService: FileMigrationService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async purgeExpiredFiles(): Promise<void> {
    await this.filesService.purgeExpired();
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async processFileStorageMigrations(): Promise<void> {
    await this.fileMigrationService.processDue();
  }
}
