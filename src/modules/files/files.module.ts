import { mkdirSync } from 'fs';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { TypeOrmModule } from '@nestjs/typeorm';

import {
  FileAttachmentEntity,
  FileEntity,
  FileStorageMigrationEntity,
} from '@/database/models/files.models';
import { FileMigrationService } from './file-migration.service';
import { createFileUrlSigner, FileUrlSigner } from './file-url-signer';
import {
  FILE_STORAGE_SETTINGS,
  loadFileStorageSettings,
  maxUploadBytes,
} from './files.config';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';
import { TempUploadCleanupInterceptor } from './temp-upload-cleanup.interceptor';
import { TempUploadStorage } from './temp-upload.storage';

const MAX_MULTIPART_FIELDS = 10;
const MAX_MULTIPART_FIELD_BYTES = 8 * 1024;

@Module({
  imports: [
    TypeOrmModule.forFeature([
      FileEntity,
      FileAttachmentEntity,
      FileStorageMigrationEntity,
    ]),
    MulterModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const settings = loadFileStorageSettings(config);
        mkdirSync(settings.uploadTempDir, { recursive: true, mode: 0o700 });

        return {
          storage: new TempUploadStorage(settings.uploadTempDir),
          limits: {
            fileSize: maxUploadBytes(settings),
            files: 1,
            fields: MAX_MULTIPART_FIELDS,
            fieldSize: MAX_MULTIPART_FIELD_BYTES,
          },
        };
      },
    }),
  ],
  controllers: [FilesController],
  providers: [
    {
      provide: FILE_STORAGE_SETTINGS,
      inject: [ConfigService],
      useFactory: loadFileStorageSettings,
    },
    {
      provide: FileUrlSigner,
      inject: [ConfigService],
      useFactory: createFileUrlSigner,
    },
    StorageProviderRegistry,
    FilesService,
    FileMigrationService,
    TempUploadCleanupInterceptor,
  ],
  exports: [
    FilesService,
    FileMigrationService,
    TempUploadCleanupInterceptor,
    MulterModule,
  ],
})
export class FilesModule {}
