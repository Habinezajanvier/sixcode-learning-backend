import {
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import type { DataSource, Repository } from 'typeorm';

import { FileStatus } from '@/common/constants.common';
import type {
  FileAttachmentEntity,
  FileEntity,
} from '@/database/models/files.models';
import type { AuthUser } from '@/types/auth';
import type { FileStorageSettings } from './files.config';
import { FileUrlSigner } from './file-url-signer';
import { FilesService, RangeNotSatisfiableError } from './files.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

const requester = { id: 'author' } as AuthUser;
const MAX_FILE_BYTES = 64;
const MAX_VIDEO_BYTES = 256;

function mp4(size: number): Buffer {
  const content = Buffer.alloc(size);
  content.write('\x00\x00\x00\x20ftypisom', 'latin1');
  return content;
}

async function readAll(stream: Readable): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('latin1');
}

describe('FilesService', () => {
  let dir: string;
  let files: Map<string, FileEntity>;
  let service: FilesService;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sixcode-files-service-'));
    files = new Map();

    const settings = {
      defaultProvider: 'local',
      enabledProviders: ['local'],
      localRoot: join(dir, 'storage'),
      maxFileBytes: MAX_FILE_BYTES,
      maxVideoBytes: MAX_VIDEO_BYTES,
      allowedExtensions: ['pdf', 'mp4', 'webm', 'vtt'],
      quarantineUploads: false,
    } as FileStorageSettings;

    let nextId = 0;
    const fileRepo = {
      create: (value: Partial<FileEntity>) => ({ ...value }),
      save: (value: FileEntity) => {
        const saved = { ...value, id: value.id ?? `file-${++nextId}` };
        files.set(saved.id, saved);
        return Promise.resolve(saved);
      },
      findOne: ({ where }: { where: { id: string } }) =>
        Promise.resolve(files.get(where.id) ?? null),
    } as unknown as Repository<FileEntity>;

    const dataSource = {
      transaction: (work: (manager: unknown) => Promise<void>) =>
        work({
          update: (_entity: unknown, where: { id: string }, values: object) => {
            Object.assign(files.get(where.id) ?? {}, values);
            return Promise.resolve();
          },
        }),
    } as unknown as DataSource;

    service = new FilesService(
      fileRepo,
      {} as Repository<FileAttachmentEntity>,
      dataSource,
      settings,
      new StorageProviderRegistry(settings),
      new FileUrlSigner('a-test-secret-that-is-long-enough-to-use', 600),
    );
  });

  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function upload(name: string, content: Buffer | string) {
    const path = join(dir, `upload-${name}`);
    await writeFile(path, content);
    return service.upload({ path, originalName: name }, requester);
  }

  describe('upload', () => {
    it('accepts a video larger than the general limit', async () => {
      const file = await upload('intro.mp4', mp4(MAX_VIDEO_BYTES));

      expect(file).toMatchObject({
        mimeType: 'video/mp4',
        size: MAX_VIDEO_BYTES,
        status: FileStatus.ACTIVE,
      });
    });

    it('refuses a video over the video limit', async () => {
      await expect(
        upload('intro.mp4', mp4(MAX_VIDEO_BYTES + 1)),
      ).rejects.toBeInstanceOf(PayloadTooLargeException);
    });

    it('keeps the general limit for other types', async () => {
      const pdf = Buffer.concat([
        Buffer.from('%PDF-1.7\n'),
        Buffer.alloc(MAX_FILE_BYTES),
      ]);

      await expect(upload('notes.pdf', pdf)).rejects.toThrow(
        new PayloadTooLargeException(
          `Files of this type may be at most ${MAX_FILE_BYTES} bytes`,
        ),
      );
    });

    it('refuses a video renamed to look like another type', async () => {
      await expect(upload('clip.webm', mp4(32))).rejects.toBeInstanceOf(
        UnsupportedMediaTypeException,
      );
    });

    it('accepts captions and refuses binary content behind a WebVTT header', async () => {
      await expect(
        upload('en.vtt', 'WEBVTT\n\n00:00.000 --> 00:01.000\nHello'),
      ).resolves.toMatchObject({ mimeType: 'text/vtt' });

      await expect(
        upload('bad.vtt', Buffer.from('WEBVTT\n\x00\x01\x02', 'latin1')),
      ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    });
  });

  describe('openDownload', () => {
    let id: string;

    beforeEach(async () => {
      ({ id } = await upload('intro.mp4', mp4(100)));
    });

    it('opens the whole file without a range', async () => {
      const download = await service.openDownload(id);

      expect(download.range).toBeNull();
      expect((await readAll(download.stream)).length).toBe(100);
    });

    it('opens only the requested range', async () => {
      const download = await service.openDownload(id, 'bytes=4-11');

      expect(download.range).toEqual({ start: 4, end: 11 });
      expect(await readAll(download.stream)).toBe('ftypisom');
    });

    it('opens a file through its signed link, with ranges', async () => {
      const { url } = await service.createSignedUrl(id);
      const query = new URL(url, 'http://localhost').searchParams;
      const expires = Number(query.get('expires'));
      const signature = query.get('signature') ?? '';

      const download = await service.openSignedDownload(
        id,
        expires,
        signature,
        'bytes=4-7',
      );
      expect(await readAll(download.stream)).toBe('ftyp');

      await expect(
        service.openSignedDownload(id, expires + 1, signature),
      ).rejects.toThrow('This link is invalid or has expired');
    });

    it('signs links to active files only', async () => {
      files.get(id)!.status = FileStatus.QUARANTINED;

      await expect(service.createSignedUrl(id)).rejects.toThrow(
        `File ${id} is quarantined and cannot be downloaded`,
      );
    });

    it('checks the signature before looking the file up', async () => {
      await expect(
        service.openSignedDownload('missing', 9_999_999_999, 'x'.repeat(43)),
      ).rejects.toThrow('This link is invalid or has expired');
    });

    it('refuses a range past the end of the file', async () => {
      await expect(
        service.openDownload(id, 'bytes=100-'),
      ).rejects.toMatchObject(new RangeNotSatisfiableError(100));
    });
  });
});
