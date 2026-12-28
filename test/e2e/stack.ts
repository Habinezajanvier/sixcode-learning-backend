import type { INestApplicationContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import request from 'supertest';

import { Permission, Role } from '@/common/constants.common';
import { AppModule } from '@/app.module';
import { configureApp } from '@/app.setup';
import { JobsService } from '@/modules/jobs/jobs.service';
import { EXECUTION_PROVIDERS } from '@/modules/execution/execution-provider';
import type { AuthUser } from '@/types/auth';
import { WorkerModule } from '@/worker/worker.module';
import { latestDataSource } from '../support/database';
import { E2E_VHOST } from './environment';
import { ProgramSimulator } from './program-simulator';

const rabbitUser = process.env.RABBITMQ_USER ?? 'sixcode';
const rabbitPass = process.env.RABBITMQ_PASS ?? 'sixcode';
const rabbitHost = process.env.RABBITMQ_HOST ?? 'localhost';

export const LIVE_JUDGE0 = process.env.E2E_PROVIDER === 'judge0';

function user(id: string, permissions: string[] = []): AuthUser {
  return {
    id,
    name: id[0].toUpperCase() + id.slice(1),
    email: `${id}@example.com`,
    role: Role.USER,
    avatarSeed: id,
    avatarUrl: null,
    permissions,
  };
}

export const USERS: Record<string, AuthUser> = {
  academy: user('academy-staff', [Permission.ACADEMY]),
  ada: user('ada'),
  bob: user('bob'),
  cy: user('cy'),
  dee: user('dee'),
};

async function management(method: string, path: string, body?: object) {
  const response = await fetch(`http://${rabbitHost}:15672/api/${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${rabbitUser}:${rabbitPass}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`RabbitMQ management ${path}: ${response.status}`);
  }
}

async function startPlatform() {
  const server: Server = createServer((req, res) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const found = req.url === '/auth/me' ? USERS[token] : undefined;

    res.writeHead(found ? 200 : 401, { 'content-type': 'application/json' });
    res.end(JSON.stringify(found ?? { error: 'Invalid or expired token' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return server;
}

export async function until<T>(
  read: () => Promise<T | undefined> | T | undefined,
  timeoutMs = LIVE_JUDGE0 ? 120_000 : 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  throw new Error('Timed out waiting');
}

export interface Stack {
  app: NestExpressApplication;
  worker: INestApplicationContext;
  simulator: ProgramSimulator;
  url: string;
  as(token: keyof typeof USERS): Client;
  connect(token: keyof typeof USERS): Promise<Socket>;
  tick(): Promise<void>;
  close(): Promise<void>;
}

export type Client = ReturnType<typeof client>;

function client(app: NestExpressApplication, token: string) {
  const server = app.getHttpServer();
  const auth = (test: request.Test) =>
    test.set('Authorization', `Bearer ${token}`);

  return {
    get: (path: string) => auth(request(server).get(`/api/v1${path}`)),
    post: (path: string, body: object = {}) =>
      auth(request(server).post(`/api/v1${path}`)).send(body),
    patch: (path: string, body: object) =>
      auth(request(server).patch(`/api/v1${path}`)).send(body),
    delete: (path: string) => auth(request(server).delete(`/api/v1${path}`)),
  };
}

export async function startStack(): Promise<Stack> {
  await management('DELETE', `vhosts/${E2E_VHOST}`);
  await management('PUT', `vhosts/${E2E_VHOST}`, {});
  await management('PUT', `permissions/${E2E_VHOST}/${rabbitUser}`, {
    configure: '.*',
    write: '.*',
    read: '.*',
  });

  const schema = await latestDataSource();
  await schema.destroy();

  const platform = await startPlatform();
  process.env.SIXCODE_API_URL = `http://127.0.0.1:${(platform.address() as AddressInfo).port}`;

  const app = configureApp(
    (
      await Test.createTestingModule({ imports: [AppModule] }).compile()
    ).createNestApplication<NestExpressApplication>(),
  );
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  const simulator = new ProgramSimulator();
  const builder = Test.createTestingModule({ imports: [WorkerModule] });
  if (!LIVE_JUDGE0) {
    builder.overrideProvider(EXECUTION_PROVIDERS).useValue([simulator]);
  }
  const worker = await builder.compile();
  await worker.init();

  const sockets: Socket[] = [];

  return {
    app,
    worker,
    simulator,
    url,
    as: (token) => client(app, token),
    async connect(token) {
      const socket = io(`${url}/leaderboard`, {
        auth: { token },
        transports: ['websocket'],
        forceNew: true,
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    },
    tick: () => app.get(JobsService).advanceContests(),
    async close() {
      for (const socket of sockets) socket.disconnect();
      await worker.close();
      await app.close();
      await new Promise((resolve) => platform.close(resolve));
      await management('DELETE', `vhosts/${E2E_VHOST}`);
    },
  };
}
