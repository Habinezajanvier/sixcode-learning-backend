import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import {
  Brackets,
  DataSource,
  In,
  IsNull,
  LessThan,
  QueryFailedError,
  Repository,
} from 'typeorm';

import { FileMigrationStatus, FileStatus } from '@/common/constants.common';
import {
  FileEntity,
  FileStorageMigrationEntity,
} from '@/database/models/files.models';
import type { AuthUser } from '@/types/auth';
import {
  FILE_STORAGE_SETTINGS,
  type FileStorageSettings,
} from './files.config';
import { StorageProvider } from './storage/storage-provider';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

const MIGRATABLE_STATUSES = [FileStatus.ACTIVE, FileStatus.QUARANTINED];
const ACTIVE_MIGRATION_STATUSES = [
  FileMigrationStatus.PENDING,
  FileMigrationStatus.PROCESSING,
];
const MAX_BACKOFF_MINUTES = 60;
const MAX_ERROR_LENGTH = 2000;

export class FileMigrationAbandonedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = FileMigrationAbandonedError.name;
  }
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(
    0,
    MAX_ERROR_LENGTH,
  );
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === '23505'
  );
}

@Injectable()
export class FileMigrationService {
  private readonly logger = new Logger(FileMigrationService.name);

  constructor(
    @InjectRepository(FileEntity)
    private readonly fileRepo: Repository<FileEntity>,

    @InjectRepository(FileStorageMigrationEntity)
    private readonly migrationRepo: Repository<FileStorageMigrationEntity>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    @Inject(FILE_STORAGE_SETTINGS)
    private readonly settings: FileStorageSettings,

    private readonly storage: StorageProviderRegistry,
  ) {}

  async schedule(
    fileId: string,
    destinationProvider: string,
    requester: AuthUser | null = null,
  ): Promise<FileStorageMigrationEntity> {
    if (!this.storage.has(destinationProvider)) {
      throw new BadRequestException(
        `Storage provider "${destinationProvider}" is not configured`,
      );
    }

    const file = await this.fileRepo.findOne({ where: { id: fileId } });
    if (!file) throw new NotFoundException(`File ${fileId} not found`);

    if (!MIGRATABLE_STATUSES.includes(file.status)) {
      throw new ConflictException(
        `File ${fileId} is ${file.status} and cannot be migrated`,
      );
    }

    const existing = await this.findActive(file.id);
    if (existing) return existing;

    if (file.provider === destinationProvider) {
      throw new ConflictException(
        `File ${fileId} is already stored on "${destinationProvider}"`,
      );
    }

    try {
      return await this.migrationRepo.save(
        this.migrationRepo.create({
          fileId: file.id,
          sourceProvider: file.provider,
          sourceKey: file.storageKey,
          sourceBucket: file.bucket,
          destinationProvider,
          destinationKey: file.storageKey,
          destinationBucket: this.storage.get(destinationProvider).bucket,
          status: FileMigrationStatus.PENDING,
          maxAttempts: this.settings.migrationMaxAttempts,
          requestedBy: requester?.id ?? null,
        }),
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.findActive(file.id);
      if (!raced) throw error;
      return raced;
    }
  }

  async scheduleBulk(
    sourceProvider: string,
    destinationProvider: string,
    limit: number,
  ): Promise<number> {
    const files = await this.fileRepo
      .createQueryBuilder('file')
      .where('file.provider = :sourceProvider', { sourceProvider })
      .andWhere('file.status IN (:...statuses)', {
        statuses: MIGRATABLE_STATUSES,
      })
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM file_storage_migrations m WHERE m.file_id = file.id AND m.status IN (:...active))`,
        { active: ACTIVE_MIGRATION_STATUSES },
      )
      .orderBy('file.createdAt', 'ASC')
      .take(limit)
      .getMany();

    let scheduled = 0;
    for (const file of files) {
      try {
        await this.schedule(file.id, destinationProvider);
        scheduled++;
      } catch (error) {
        this.logger.warn(
          `Could not schedule migration of file ${file.id}: ${errorMessage(error)}`,
        );
      }
    }

    return scheduled;
  }

  async retry(migrationId: string): Promise<void> {
    const result = await this.migrationRepo.update(
      { id: migrationId, status: FileMigrationStatus.FAILED },
      {
        status: FileMigrationStatus.PENDING,
        attempts: 0,
        nextAttemptAt: null,
        lastError: null,
      },
    );

    if (!result.affected) {
      throw new ConflictException(
        `Storage migration ${migrationId} is not in a failed state`,
      );
    }
  }

  async processDue(): Promise<void> {
    await this.recoverStalled();

    const due = await this.migrationRepo
      .createQueryBuilder('migration')
      .select('migration.id', 'id')
      .where('migration.status = :status', {
        status: FileMigrationStatus.PENDING,
      })
      .andWhere('migration.attempts < migration.maxAttempts')
      .andWhere(
        new Brackets((qb) =>
          qb
            .where('migration.nextAttemptAt IS NULL')
            .orWhere('migration.nextAttemptAt <= :now', { now: new Date() }),
        ),
      )
      .orderBy('migration.createdAt', 'ASC')
      .limit(this.settings.migrationBatchSize)
      .getRawMany<{ id: string }>();

    for (const { id } of due) {
      await this.process(id);
    }

    await this.cleanupSources();
  }

  async process(migrationId: string): Promise<void> {
    const claim = await this.migrationRepo
      .createQueryBuilder()
      .update(FileStorageMigrationEntity)
      .set({
        status: FileMigrationStatus.PROCESSING,
        attempts: () => '"attempts" + 1',
        startedAt: new Date(),
      })
      .where('id = :id', { id: migrationId })
      .andWhere('status = :status', { status: FileMigrationStatus.PENDING })
      .andWhere('attempts < max_attempts')
      .execute();

    if (!claim.affected) return;

    const migration = await this.migrationRepo.findOneOrFail({
      where: { id: migrationId },
    });

    try {
      await this.migrate(migration);
    } catch (error) {
      await this.recordFailure(migration, error);
    }
  }

  private async migrate(migration: FileStorageMigrationEntity): Promise<void> {
    const file = await this.fileRepo.findOne({
      where: { id: migration.fileId },
      withDeleted: true,
    });

    if (
      this.isAt(file, migration.destinationProvider, migration.destinationKey)
    ) {
      await this.complete(migration);
      await this.deleteSource(migration);
      return;
    }

    if (!file || file.deletedAt || !MIGRATABLE_STATUSES.includes(file.status)) {
      throw new FileMigrationAbandonedError(
        `File ${migration.fileId} is no longer available for migration`,
      );
    }

    if (!this.isAt(file, migration.sourceProvider, migration.sourceKey)) {
      throw new FileMigrationAbandonedError(
        `File ${migration.fileId} is no longer stored at the migration source`,
      );
    }

    const source = this.storage.get(migration.sourceProvider);
    const destination = this.storage.get(migration.destinationProvider);

    const copied = await destination.put(
      migration.destinationKey,
      await source.get(migration.sourceKey),
      { contentType: file.mimeType },
    );

    this.assertMatches(file, copied.size, copied.checksum, 'copy');

    const verified = await this.measure(destination, migration.destinationKey);
    this.assertMatches(file, verified.size, verified.checksum, 'verification');

    await this.dataSource.transaction(async (manager) => {
      const moved = await manager.update(
        FileEntity,
        {
          id: file.id,
          provider: migration.sourceProvider,
          storageKey: migration.sourceKey,
        },
        {
          provider: migration.destinationProvider,
          storageKey: migration.destinationKey,
          bucket: migration.destinationBucket,
        },
      );

      if (!moved.affected) {
        throw new Error(
          `File ${file.id} changed location while it was being migrated`,
        );
      }

      await manager.update(
        FileStorageMigrationEntity,
        { id: migration.id },
        {
          status: FileMigrationStatus.COMPLETED,
          completedAt: new Date(),
          lastError: null,
          nextAttemptAt: null,
        },
      );
    });

    this.logger.log(
      `Migrated file ${file.id} from ${migration.sourceProvider} to ${migration.destinationProvider}`,
    );

    await this.deleteSource(migration);
  }

  private async complete(migration: FileStorageMigrationEntity): Promise<void> {
    await this.migrationRepo.update(
      { id: migration.id },
      {
        status: FileMigrationStatus.COMPLETED,
        completedAt: new Date(),
        lastError: null,
        nextAttemptAt: null,
      },
    );
  }

  private async recordFailure(
    migration: FileStorageMigrationEntity,
    error: unknown,
  ): Promise<void> {
    const message = errorMessage(error);
    const terminal =
      error instanceof FileMigrationAbandonedError ||
      migration.attempts >= migration.maxAttempts;

    this.logger.warn(
      `Storage migration ${migration.id} attempt ${migration.attempts} failed: ${message}`,
    );

    await this.discardDestinationCopy(migration);

    const backoffMinutes = Math.min(
      2 ** Math.max(migration.attempts - 1, 0),
      MAX_BACKOFF_MINUTES,
    );

    await this.migrationRepo.update(
      { id: migration.id, status: FileMigrationStatus.PROCESSING },
      {
        status: terminal
          ? FileMigrationStatus.FAILED
          : FileMigrationStatus.PENDING,
        lastError: message,
        nextAttemptAt: terminal
          ? null
          : new Date(Date.now() + backoffMinutes * 60_000),
      },
    );
  }

  private async discardDestinationCopy(
    migration: FileStorageMigrationEntity,
  ): Promise<void> {
    try {
      const file = await this.fileRepo.findOne({
        where: { id: migration.fileId },
        withDeleted: true,
      });

      if (
        this.isAt(file, migration.destinationProvider, migration.destinationKey)
      ) {
        return;
      }

      await this.storage
        .get(migration.destinationProvider)
        .delete(migration.destinationKey);
    } catch (error) {
      this.logger.warn(
        `Could not discard destination copy for migration ${migration.id}: ${errorMessage(error)}`,
      );
    }
  }

  private async deleteSource(
    migration: FileStorageMigrationEntity,
  ): Promise<void> {
    if (migration.sourceDeletedAt) return;

    try {
      await this.storage
        .get(migration.sourceProvider)
        .delete(migration.sourceKey);
      await this.migrationRepo.update(
        { id: migration.id },
        { sourceDeletedAt: new Date() },
      );
    } catch (error) {
      this.logger.warn(
        `Could not delete source object of migration ${migration.id}: ${errorMessage(error)}`,
      );
    }
  }

  private async cleanupSources(): Promise<void> {
    const pending = await this.migrationRepo.find({
      where: {
        status: FileMigrationStatus.COMPLETED,
        sourceDeletedAt: IsNull(),
      },
      take: this.settings.migrationBatchSize,
    });

    for (const migration of pending) {
      await this.deleteSource(migration);
    }
  }

  private async recoverStalled(): Promise<void> {
    const cutoff = new Date(
      Date.now() - this.settings.migrationStallMinutes * 60_000,
    );

    const stalled = await this.migrationRepo.find({
      where: {
        status: FileMigrationStatus.PROCESSING,
        updatedAt: LessThan(cutoff),
      },
      take: this.settings.migrationBatchSize,
    });

    for (const migration of stalled) {
      await this.recordFailure(
        migration,
        new Error('Migration stalled while processing'),
      );
    }
  }

  private async measure(
    provider: StorageProvider,
    key: string,
  ): Promise<{ size: number; checksum: string }> {
    const hash = createHash('sha256');
    let size = 0;

    for await (const chunk of await provider.get(key)) {
      const bytes = chunk as Buffer;
      hash.update(bytes);
      size += bytes.length;
    }

    return { size, checksum: hash.digest('hex') };
  }

  private assertMatches(
    file: FileEntity,
    size: number,
    checksum: string,
    stage: string,
  ): void {
    if (size !== file.size || checksum !== file.checksum) {
      throw new Error(
        `Integrity check failed during ${stage} of file ${file.id}: expected ${file.size} bytes / ${file.checksum}, got ${size} bytes / ${checksum}`,
      );
    }
  }

  private isAt(
    file: FileEntity | null,
    provider: string,
    key: string,
  ): boolean {
    return !!file && file.provider === provider && file.storageKey === key;
  }

  private findActive(
    fileId: string,
  ): Promise<FileStorageMigrationEntity | null> {
    return this.migrationRepo.findOne({
      where: { fileId, status: In(ACTIVE_MIGRATION_STATUSES) },
    });
  }
}
