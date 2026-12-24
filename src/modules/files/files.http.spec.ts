import {
  type INestApplication,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { getDataSourceToken, getRepositoryToken } from '@nestjs/typeorm';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import request from 'supertest';

import { API_PREFIX, FileStatus } from '@/common/constants.common';
import { HttpExceptionFilter } from '@/common/http-exception.filter';
import {
  FileAttachmentEntity,
  FileEntity,
} from '@/database/models/files.models';
import { AuthGuard } from '@/guards/auth.guard';
import { AuthService } from '@/modules/auth/auth.service';
import { FileUrlSigner } from './file-url-signer';
import {
  FILE_STORAGE_SETTINGS,
  type FileStorageSettings,
} from './files.config';
import { FilesController } from './files.controller';
import { FilesService } from './files.service';
import { StorageProviderRegistry } from './storage/storage-provider.registry';

const FILE_ID = '9b2c4e6a-8d0f-4a1b-9c3d-5e7f9a1b3c5d';
const TOKEN = 'learner-token';
const CONTENT = 'WEBVTT\n\n00:00.000 --> 00:01.000\nHello';

describe('signed file links over HTTP', () => {
  let dir: string;
  let app: INestApplication;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sixcode-files-http-'));
    const settings = {
      defaultProvider: 'local',
      enabledProviders: ['local'],
      localRoot: dir,
    } as FileStorageSettings;
    const storage = new StorageProviderRegistry(settings);
    await storage
      .getDefault()
      .put('lesson/media/en.vtt', Readable.from(Buffer.from(CONTENT)), {
        contentType: 'text/vtt',
      });

    const file = {
      id: FILE_ID,
      originalName: 'en.vtt',
      mimeType: 'text/vtt',
      extension: 'vtt',
      size: CONTENT.length,
      status: FileStatus.ACTIVE,
      provider: 'local',
      storageKey: 'lesson/media/en.vtt',
    } as FileEntity;

    const moduleRef = await Test.createTestingModule({
      controllers: [FilesController],
      providers: [
        FilesService,
        { provide: FILE_STORAGE_SETTINGS, useValue: settings },
        { provide: StorageProviderRegistry, useValue: storage },
        {
          provide: FileUrlSigner,
          useValue: new FileUrlSigner(
            'a-test-secret-that-is-long-enough-to-use',
            600,
          ),
        },
        {
          provide: getRepositoryToken(FileEntity),
          useValue: {
            findOne: ({ where }: { where: { id: string } }) =>
              Promise.resolve(where.id === FILE_ID ? file : null),
          },
        },
        { provide: getRepositoryToken(FileAttachmentEntity), useValue: {} },
        { provide: getDataSourceToken(), useValue: {} },
        {
          provide: AuthService,
          useValue: {
            authenticate: (token: string) =>
              token === TOKEN
                ? Promise.resolve({ id: 'learner', permissions: [] })
                : Promise.reject(new UnauthorizedException()),
          },
        },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix(API_PREFIX);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await rm(dir, { recursive: true, force: true });
  });

  const server = () => app.getHttpServer() as Parameters<typeof request>[0];

  async function signedPath(): Promise<string> {
    const res = await request(server())
      .post(`/${API_PREFIX}/files/${FILE_ID}/signed-url`)
      .set('Authorization', `Bearer ${TOKEN}`)
      .expect(200);
    return (res.body as { url: string }).url;
  }

  it('needs a signed-in user to make a link', async () => {
    await request(server())
      .post(`/${API_PREFIX}/files/${FILE_ID}/signed-url`)
      .expect(401);
  });

  it('serves the file through the link without a token', async () => {
    const res = await request(server())
      .get(await signedPath())
      .expect(200);

    expect(res.text).toBe(CONTENT);
    expect(res.headers['content-type']).toMatch(/^text\/vtt/);
    expect(res.headers['content-disposition']).toMatch(/^inline;/);
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['accept-ranges']).toBe('bytes');
  });

  it('serves ranges through the link', async () => {
    const res = await request(server())
      .get(await signedPath())
      .set('Range', 'bytes=0-5')
      .expect(206);

    expect(res.text).toBe('WEBVTT');
    expect(res.headers['content-range']).toBe(`bytes 0-5/${CONTENT.length}`);
  });

  it('refuses a tampered link', async () => {
    const path = await signedPath();
    const tampered = path.replace(/expires=(\d+)/, (_, n: string) => {
      return `expires=${Number(n) + 60}`;
    });

    await request(server()).get(tampered).expect(403);
  });

  it('refuses a malformed link', async () => {
    await request(server())
      .get(`/${API_PREFIX}/files/${FILE_ID}/signed-content?expires=soon`)
      .expect(400);
  });

  it('still needs a token for the regular content route', async () => {
    await request(server())
      .get(`/${API_PREFIX}/files/${FILE_ID}/content`)
      .expect(401);
  });
});
