import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ConfigService } from '@nestjs/config';

export const FILE_STORAGE_SETTINGS = Symbol('FILE_STORAGE_SETTINGS');

export interface FileStorageSettings {
  defaultProvider: string;
  enabledProviders: string[];
  localRoot: string;
  uploadTempDir: string;
  maxFileBytes: number;
  allowedExtensions: string[];
  quarantineUploads: boolean;
  deletedRetentionDays: number;
  failedUploadGraceMinutes: number;
  tempUploadMaxAgeMinutes: number;
  purgeBatchSize: number;
  migrationMaxAttempts: number;
  migrationBatchSize: number;
  migrationStallMinutes: number;
}

const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
const DEFAULT_ALLOWED_EXTENSIONS = [
  'pdf',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'zip',
];

function positiveInt(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function list(value: string | undefined, fallback: string[]): string[] {
  const items = (value ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean);
  return items.length ? [...new Set(items)] : fallback;
}

export function loadFileStorageSettings(
  config: ConfigService,
): FileStorageSettings {
  const defaultProvider = (
    config.get<string>('FILE_STORAGE_DEFAULT_PROVIDER') ?? 'local'
  )
    .trim()
    .toLowerCase();

  return {
    defaultProvider,
    enabledProviders: list(config.get<string>('FILE_STORAGE_PROVIDERS'), [
      defaultProvider,
    ]),
    localRoot: resolve(
      config.get<string>('FILE_STORAGE_LOCAL_ROOT') || './storage/files',
    ),
    uploadTempDir: resolve(
      config.get<string>('FILE_UPLOAD_TMP_DIR') ||
        join(tmpdir(), 'sixcode-learning-uploads'),
    ),
    maxFileBytes: positiveInt(
      config.get('FILE_MAX_SIZE_BYTES'),
      DEFAULT_MAX_FILE_BYTES,
    ),
    allowedExtensions: list(
      config.get<string>('FILE_ALLOWED_EXTENSIONS'),
      DEFAULT_ALLOWED_EXTENSIONS,
    ),
    quarantineUploads:
      config.get<string>('FILE_QUARANTINE_NEW_UPLOADS') === 'true',
    deletedRetentionDays: positiveInt(
      config.get('FILE_DELETED_RETENTION_DAYS'),
      30,
    ),
    failedUploadGraceMinutes: positiveInt(
      config.get('FILE_FAILED_UPLOAD_GRACE_MINUTES'),
      60,
    ),
    tempUploadMaxAgeMinutes: positiveInt(
      config.get('FILE_TEMP_UPLOAD_MAX_AGE_MINUTES'),
      24 * 60,
    ),
    purgeBatchSize: positiveInt(config.get('FILE_PURGE_BATCH_SIZE'), 100),
    migrationMaxAttempts: positiveInt(
      config.get('FILE_MIGRATION_MAX_ATTEMPTS'),
      5,
    ),
    migrationBatchSize: positiveInt(
      config.get('FILE_MIGRATION_BATCH_SIZE'),
      10,
    ),
    migrationStallMinutes: positiveInt(
      config.get('FILE_MIGRATION_STALL_MINUTES'),
      30,
    ),
  };
}
