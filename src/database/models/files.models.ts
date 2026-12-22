import {
  Check,
  Column,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
} from 'typeorm';

import { FileMigrationStatus, FileStatus } from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';

const ACTIVE_MIGRATION_STATUSES = [
  FileMigrationStatus.PENDING,
  FileMigrationStatus.PROCESSING,
]
  .map((status) => `'${status}'`)
  .join(', ');

@Entity('files')
@Check(enumCheck('status', FileStatus))
@Check(`"size" >= 0`)
@Index(['provider', 'storageKey'], { unique: true })
@Index(['status', 'updatedAt'])
export class FileEntity extends BaseModel {
  @Column({ name: 'original_name', length: 255 })
  originalName: string;

  @Column({ name: 'storage_name', length: 255 })
  storageName: string;

  @Column({ length: 32 })
  provider: string;

  @Column({ name: 'storage_key', length: 512 })
  storageKey: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  bucket: string | null;

  @Column({ name: 'mime_type', length: 127 })
  mimeType: string;

  @Column({ length: 16 })
  extension: string;

  @Column({ type: 'bigint', transformer: decimalTransformer })
  size: number;

  @Column({ type: 'varchar', length: 64, nullable: true })
  checksum: string | null;

  @Column({ type: 'varchar', length: 50, default: FileStatus.ACTIVE })
  status: FileStatus;

  @Column({
    name: 'uploaded_by',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  @Index()
  uploadedBy: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ name: 'purged_at', type: 'timestamptz', nullable: true })
  purgedAt: Date | null;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}

@Entity('file_attachments')
@Index(['fileId', 'resourceName', 'entityType', 'entityId'], {
  unique: true,
  where: `"deleted_at" IS NULL`,
})
@Index(['resourceName', 'entityType', 'entityId'])
export class FileAttachmentEntity extends BaseModel {
  @Column({ name: 'file_id', type: 'uuid' })
  @Index()
  fileId: string;

  @ManyToOne(() => FileEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'file_id' })
  file: FileEntity;

  @Column({ name: 'resource_name', length: 64 })
  resourceName: string;

  @Column({ name: 'entity_type', length: 64 })
  entityType: string;

  @Column({ name: 'entity_id', type: 'uuid' })
  entityId: string;

  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({
    name: 'attached_by',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  attachedBy: string | null;

  @Column({
    name: 'detached_by',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  detachedBy: string | null;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}

@Entity('file_storage_migrations')
@Check(enumCheck('status', FileMigrationStatus))
@Index(['fileId'], {
  unique: true,
  where: `"status" IN (${ACTIVE_MIGRATION_STATUSES})`,
})
@Index(['status', 'nextAttemptAt'])
export class FileStorageMigrationEntity extends BaseModel {
  @Column({ name: 'file_id', type: 'uuid' })
  fileId: string;

  @ManyToOne(() => FileEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'file_id' })
  file: FileEntity;

  @Column({ name: 'source_provider', length: 32 })
  sourceProvider: string;

  @Column({ name: 'source_key', length: 512 })
  sourceKey: string;

  @Column({
    name: 'source_bucket',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  sourceBucket: string | null;

  @Column({ name: 'destination_provider', length: 32 })
  destinationProvider: string;

  @Column({ name: 'destination_key', length: 512 })
  destinationKey: string;

  @Column({
    name: 'destination_bucket',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  destinationBucket: string | null;

  @Column({
    type: 'varchar',
    length: 50,
    default: FileMigrationStatus.PENDING,
  })
  status: FileMigrationStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ name: 'max_attempts', type: 'int', default: 5 })
  maxAttempts: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError: string | null;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ name: 'source_deleted_at', type: 'timestamptz', nullable: true })
  sourceDeletedAt: Date | null;

  @Column({
    name: 'requested_by',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  requestedBy: string | null;
}
