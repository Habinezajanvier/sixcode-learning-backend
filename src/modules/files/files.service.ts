import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { createReadStream } from 'fs';
import { open, readFile, readdir, rm, stat } from 'fs/promises';
import { extname, join } from 'path';
import { Readable } from 'stream';
import {
  DataSource,
  In,
  IsNull,
  LessThan,
  QueryFailedError,
  Repository,
} from 'typeorm';

import { FileStatus } from '@/common/constants.common';
import {
  FileAttachmentEntity,
  FileEntity,
} from '@/database/models/files.models';
import {
  type ByteRange,
  parseByteRange,
  UNSATISFIABLE_RANGE,
} from '@/helpers/byte-range.helper';
import {
  detectFileType,
  FILE_SIGNATURE_BYTES,
  isUtf8Text,
  isVideoType,
} from '@/helpers/file-signature.helper';
import { PaginatedResult, paginate } from '@/helpers/pagination.helper';
import type { AuthUser } from '@/types/auth';
import { GetFilesDto } from './dto/file.dto';
import { FileAttachmentTarget } from './file-attachment';
import {
  FILE_STORAGE_SETTINGS,
  type FileStorageSettings,
  maxUploadBytes,
} from './files.config';
import { FileUrlSigner, type SignedFileUrl } from './file-url-signer';
import { generateStorageKey } from './storage/storage-key';
import { StorageObjectNotFoundError } from './storage/storage-provider';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

export interface FileUploadSource {
  path: string;
  originalName: string;
}

export interface FileUploadOptions {
  attachTo?: FileAttachmentTarget & { expiresAt?: Date | null };
  metadata?: Record<string, unknown> | null;
}

export interface FileView {
  id: string;
  originalName: string;
  mimeType: string;
  extension: string;
  size: number;
  checksum: string | null;
  status: FileStatus;
  uploadedBy: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FileAttachmentView {
  id: string;
  fileId: string;
  resourceName: string;
  entityType: string;
  entityId: string;
  expiresAt: Date | null;
  attachedBy: string | null;
  createdAt: Date;
}

export interface AttachedFileView extends FileView {
  resourceName: string;
  entityType: string;
  entityId: string;
  expiresAt: Date | null;
}

export interface FileDownload {
  file: FileView;
  stream: Readable;
  /** The part of the file being sent, or null for all of it. */
  range: ByteRange | null;
}

/** A `Range` header that starts past the end of the file (HTTP 416). */
export class RangeNotSatisfiableError extends Error {
  constructor(readonly size: number) {
    super('Requested range not satisfiable');
    this.name = RangeNotSatisfiableError.name;
  }
}

const VISIBLE_STATUSES = [FileStatus.ACTIVE, FileStatus.QUARANTINED];
const UNIQUE_VIOLATION = '23505';
const MAX_ORIGINAL_NAME_LENGTH = 255;

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code ===
      UNIQUE_VIOLATION
  );
}

export function sanitizeOriginalName(name: string): string {
  const base = [...(name.split(/[\\/]/).pop() ?? '').normalize('NFC')]
    .filter((char) => char.charCodeAt(0) >= 0x20 && char !== '\u007f')
    .join('')
    .replace(/["<>|:*?]/g, '')
    .trim();

  if (!base || base === '.' || base === '..') return 'file';
  if (base.length <= MAX_ORIGINAL_NAME_LENGTH) return base;

  const extension = extname(base).slice(0, 17);
  return base.slice(0, MAX_ORIGINAL_NAME_LENGTH - extension.length) + extension;
}

export function toFileView(file: FileEntity): FileView {
  return {
    id: file.id,
    originalName: file.originalName,
    mimeType: file.mimeType,
    extension: file.extension,
    size: file.size,
    checksum: file.checksum,
    status: file.status,
    uploadedBy: file.uploadedBy,
    metadata: file.metadata,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
  };
}

function toAttachmentView(link: FileAttachmentEntity): FileAttachmentView {
  return {
    id: link.id,
    fileId: link.fileId,
    resourceName: link.resourceName,
    entityType: link.entityType,
    entityId: link.entityId,
    expiresAt: link.expiresAt,
    attachedBy: link.attachedBy,
    createdAt: link.createdAt,
  };
}

@Injectable()
export class FilesService {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @InjectRepository(FileEntity)
    private readonly fileRepo: Repository<FileEntity>,

    @InjectRepository(FileAttachmentEntity)
    private readonly attachmentRepo: Repository<FileAttachmentEntity>,

    @InjectDataSource()
    private readonly dataSource: DataSource,

    @Inject(FILE_STORAGE_SETTINGS)
    private readonly settings: FileStorageSettings,

    private readonly storage: StorageProviderRegistry,

    private readonly urlSigner: FileUrlSigner,
  ) {}

  async upload(
    source: FileUploadSource,
    requester: AuthUser,
    options: FileUploadOptions = {},
  ): Promise<FileView> {
    const originalName = sanitizeOriginalName(source.originalName);
    const extension = extname(originalName).slice(1).toLowerCase();

    if (!this.settings.allowedExtensions.includes(extension)) {
      throw new UnsupportedMediaTypeException(
        `Allowed file types: ${this.settings.allowedExtensions.join(', ')}`,
      );
    }

    const { size } = await stat(source.path);

    if (size === 0) {
      throw new BadRequestException('The uploaded file is empty');
    }
    if (size > maxUploadBytes(this.settings)) {
      throw new PayloadTooLargeException(
        `Files may be at most ${maxUploadBytes(this.settings)} bytes`,
      );
    }

    const detected = detectFileType(await this.readHead(source.path));

    if (!detected || !detected.extensions.includes(extension)) {
      throw new UnsupportedMediaTypeException(
        'The file content does not match its type',
      );
    }

    const video = isVideoType(detected.mimeType);
    const limit = video
      ? this.settings.maxVideoBytes
      : this.settings.maxFileBytes;
    if (size > limit) {
      throw new PayloadTooLargeException(
        `${video ? 'Videos' : 'Files of this type'} may be at most ${limit} bytes`,
      );
    }

    // Text files are small (they fall under maxFileBytes), so read them whole.
    if (
      detected.mimeType.startsWith('text/') &&
      !isUtf8Text(await readFile(source.path))
    ) {
      throw new UnsupportedMediaTypeException(
        'The file content does not match its type',
      );
    }

    const provider = this.storage.getDefault();
    const { key, name } = generateStorageKey(extension, options.attachTo);

    const file = await this.fileRepo.save(
      this.fileRepo.create({
        originalName,
        storageName: name,
        provider: provider.name,
        storageKey: key,
        bucket: provider.bucket,
        mimeType: detected.mimeType,
        extension,
        size,
        checksum: null,
        status: FileStatus.FAILED,
        uploadedBy: requester.id,
        metadata: options.metadata ?? null,
      }),
    );

    try {
      const stored = await provider.put(key, createReadStream(source.path), {
        contentType: detected.mimeType,
      });

      if (stored.size !== size) {
        throw new Error(
          `Stored ${stored.size} bytes but received ${size} bytes`,
        );
      }

      file.checksum = stored.checksum;
      file.status = this.settings.quarantineUploads
        ? FileStatus.QUARANTINED
        : FileStatus.ACTIVE;

      await this.dataSource.transaction(async (manager) => {
        await manager.update(
          FileEntity,
          { id: file.id, status: FileStatus.FAILED },
          { checksum: file.checksum, status: file.status },
        );

        if (options.attachTo) {
          await manager.save(
            manager.create(FileAttachmentEntity, {
              fileId: file.id,
              resourceName: options.attachTo.resourceName,
              entityType: options.attachTo.entityType,
              entityId: options.attachTo.entityId,
              expiresAt: options.attachTo.expiresAt ?? null,
              attachedBy: requester.id,
            }),
          );
        }
      });
    } catch (error) {
      this.logger.error(
        `Upload of file ${file.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      await provider.delete(key).catch(() => undefined);
      throw error;
    }

    return toFileView(file);
  }

  async findOne(id: string): Promise<FileView> {
    return toFileView(await this.loadFile(id));
  }

  /** A time-limited link to an active file's content, for media elements. */
  async createSignedUrl(id: string): Promise<SignedFileUrl> {
    const file = await this.loadFile(id);

    if (file.status !== FileStatus.ACTIVE) {
      throw new ConflictException(
        `File ${id} is ${file.status} and cannot be downloaded`,
      );
    }

    return this.urlSigner.url(file.id);
  }

  /**
   * Opens a file through a signed link. The signature is checked before the
   * file is looked up, so an invalid link reveals nothing about the file.
   */
  async openSignedDownload(
    id: string,
    expires: number,
    signature: string,
    rangeHeader?: string,
  ): Promise<FileDownload> {
    if (!this.urlSigner.verify(id, expires, signature)) {
      throw new ForbiddenException('This link is invalid or has expired');
    }
    return this.openDownload(id, rangeHeader);
  }

  /**
   * Opens a file's content. With a `Range` header, opens only that part;
   * throws `RangeNotSatisfiableError` if it starts past the end.
   */
  async openDownload(id: string, rangeHeader?: string): Promise<FileDownload> {
    const file = await this.loadFile(id);

    if (file.status !== FileStatus.ACTIVE) {
      throw new ConflictException(
        `File ${id} is ${file.status} and cannot be downloaded`,
      );
    }

    const range = parseByteRange(rangeHeader, file.size);
    if (range === UNSATISFIABLE_RANGE) {
      throw new RangeNotSatisfiableError(file.size);
    }

    try {
      const stream = await this.storage
        .get(file.provider)
        .get(file.storageKey, range ?? undefined);
      return { file: toFileView(file), stream, range };
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        this.logger.error(`Content of file ${id} is missing from storage`);
        throw new NotFoundException(`Content of file ${id} is unavailable`);
      }
      throw error;
    }
  }

  async findAll(query: GetFilesDto): Promise<PaginatedResult<FileView>> {
    const qb = this.fileRepo.createQueryBuilder('file');

    if (query.status === FileStatus.DELETED) qb.withDeleted();

    if (query.status) {
      qb.andWhere('file.status = :status', { status: query.status });
    } else {
      qb.andWhere('file.status IN (:...visible)', {
        visible: VISIBLE_STATUSES,
      });
    }
    if (query.mimeType) {
      qb.andWhere('file.mimeType = :mimeType', { mimeType: query.mimeType });
    }
    if (query.extension) {
      qb.andWhere('file.extension = :extension', {
        extension: query.extension.toLowerCase(),
      });
    }
    if (query.uploadedBy) {
      qb.andWhere('file.uploadedBy = :uploadedBy', {
        uploadedBy: query.uploadedBy,
      });
    }
    if (query.search) {
      qb.andWhere('file.originalName ILIKE :search', {
        search: `%${query.search.replace(/[\\%_]/g, '\\$&')}%`,
      });
    }
    if (query.from) {
      qb.andWhere('file.createdAt >= :from', { from: new Date(query.from) });
    }
    if (query.to) {
      qb.andWhere('file.createdAt <= :to', { to: new Date(query.to) });
    }

    if (query.resourceName || query.entityType || query.entityId) {
      qb.innerJoin(
        FileAttachmentEntity,
        'link',
        'link.fileId = file.id AND link.deletedAt IS NULL',
      );
      if (query.resourceName) {
        qb.andWhere('link.resourceName = :resourceName', {
          resourceName: query.resourceName,
        });
      }
      if (query.entityType) {
        qb.andWhere('link.entityType = :entityType', {
          entityType: query.entityType,
        });
      }
      if (query.entityId) {
        qb.andWhere('link.entityId = :entityId', { entityId: query.entityId });
      }
    }

    const { items, meta } = await paginate(qb, query);

    return { items: items.map(toFileView), meta };
  }

  async attach(
    fileId: string,
    target: FileAttachmentTarget & { expiresAt?: Date | null },
    requester: AuthUser,
  ): Promise<FileAttachmentView> {
    const file = await this.loadFile(fileId);

    if (!VISIBLE_STATUSES.includes(file.status)) {
      throw new ConflictException(
        `File ${fileId} is ${file.status} and cannot be attached`,
      );
    }

    const existing = await this.findAttachment(file.id, target);
    if (existing) return toAttachmentView(existing);

    try {
      const link = await this.attachmentRepo.save(
        this.attachmentRepo.create({
          fileId: file.id,
          resourceName: target.resourceName,
          entityType: target.entityType,
          entityId: target.entityId,
          expiresAt: target.expiresAt ?? null,
          attachedBy: requester.id,
        }),
      );
      return toAttachmentView(link);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await this.findAttachment(file.id, target);
      if (!raced) throw error;
      return toAttachmentView(raced);
    }
  }

  async detach(
    fileId: string,
    target: FileAttachmentTarget,
    requester: AuthUser,
  ): Promise<void> {
    const file = await this.loadFile(fileId);
    const link = await this.findAttachment(file.id, target);

    if (!link) {
      throw new NotFoundException(
        `File ${fileId} is not attached to ${target.resourceName} ${target.entityType} ${target.entityId}`,
      );
    }

    await this.dataSource.transaction(async (manager) => {
      const now = new Date();

      await manager.update(
        FileAttachmentEntity,
        { id: link.id },
        { deletedAt: now, detachedBy: requester.id },
      );

      const remaining = await manager.count(FileAttachmentEntity, {
        where: { fileId: file.id },
      });
      if (remaining) return;

      await manager.update(
        FileEntity,
        { id: file.id, deletedAt: IsNull() },
        { status: FileStatus.DELETED, deletedAt: now },
      );
    });
  }

  async findAttachments(fileId: string): Promise<FileAttachmentView[]> {
    const file = await this.loadFile(fileId);
    const links = await this.attachmentRepo.find({
      where: { fileId: file.id },
      order: { createdAt: 'ASC' },
    });
    return links.map(toAttachmentView);
  }

  async findForEntity(
    target: FileAttachmentTarget,
  ): Promise<AttachedFileView[]> {
    const links = await this.attachmentRepo
      .createQueryBuilder('link')
      .innerJoinAndSelect('link.file', 'file')
      .where('link.resourceName = :resourceName', {
        resourceName: target.resourceName,
      })
      .andWhere('link.entityType = :entityType', {
        entityType: target.entityType,
      })
      .andWhere('link.entityId = :entityId', { entityId: target.entityId })
      .andWhere('file.status IN (:...visible)', { visible: VISIBLE_STATUSES })
      .orderBy('link.createdAt', 'ASC')
      .getMany();

    return links.map((link) => ({
      ...toFileView(link.file),
      resourceName: link.resourceName,
      entityType: link.entityType,
      entityId: link.entityId,
      expiresAt: link.expiresAt,
    }));
  }

  async purgeExpired(): Promise<void> {
    await this.purgeFailedUploads();
    await this.purgeDeletedFiles();
    await this.sweepTempUploads();
  }

  private async purgeFailedUploads(): Promise<void> {
    const cutoff = new Date(
      Date.now() - this.settings.failedUploadGraceMinutes * 60_000,
    );

    const failed = await this.fileRepo.find({
      where: {
        status: FileStatus.FAILED,
        purgedAt: IsNull(),
        updatedAt: LessThan(cutoff),
      },
      withDeleted: true,
      take: this.settings.purgeBatchSize,
    });

    const purged = await this.purgeContent(failed);

    if (purged.length) {
      await this.fileRepo.update(
        { id: In(purged), status: FileStatus.FAILED },
        { purgedAt: new Date(), deletedAt: new Date() },
      );
      this.logger.log(`Purged ${purged.length} failed upload(s)`);
    }
  }

  private async purgeDeletedFiles(): Promise<void> {
    const cutoff = new Date(
      Date.now() - this.settings.deletedRetentionDays * 24 * 60 * 60_000,
    );

    const deleted = await this.fileRepo.find({
      where: {
        status: FileStatus.DELETED,
        purgedAt: IsNull(),
        deletedAt: LessThan(cutoff),
      },
      withDeleted: true,
      take: this.settings.purgeBatchSize,
    });

    const purged = await this.purgeContent(deleted);

    if (purged.length) {
      await this.fileRepo.update(
        { id: In(purged), status: FileStatus.DELETED },
        { purgedAt: new Date() },
      );
      this.logger.log(`Purged content of ${purged.length} deleted file(s)`);
    }
  }

  private async purgeContent(files: FileEntity[]): Promise<string[]> {
    const purged: string[] = [];

    for (const file of files) {
      try {
        await this.storage.get(file.provider).delete(file.storageKey);
        purged.push(file.id);
      } catch (error) {
        this.logger.warn(
          `Could not purge content of file ${file.id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    return purged;
  }

  private async sweepTempUploads(): Promise<void> {
    const directory = this.settings.uploadTempDir;
    const cutoff = Date.now() - this.settings.tempUploadMaxAgeMinutes * 60_000;

    let entries: string[];
    try {
      entries = await readdir(directory);
    } catch {
      return;
    }

    for (const entry of entries) {
      const path = join(directory, entry);
      try {
        const info = await stat(path);
        if (info.isFile() && info.mtimeMs < cutoff) {
          await rm(path, { force: true });
        }
      } catch {
        continue;
      }
    }
  }

  private async loadFile(id: string): Promise<FileEntity> {
    const file = await this.fileRepo.findOne({ where: { id } });
    if (!file) throw new NotFoundException(`File ${id} not found`);
    return file;
  }

  private findAttachment(
    fileId: string,
    target: FileAttachmentTarget,
  ): Promise<FileAttachmentEntity | null> {
    return this.attachmentRepo.findOne({
      where: {
        fileId,
        resourceName: target.resourceName,
        entityType: target.entityType,
        entityId: target.entityId,
      },
    });
  }

  private async readHead(path: string): Promise<Buffer> {
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(FILE_SIGNATURE_BYTES);
      const { bytesRead } = await handle.read(
        buffer,
        0,
        FILE_SIGNATURE_BYTES,
        0,
      );
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  }
}
