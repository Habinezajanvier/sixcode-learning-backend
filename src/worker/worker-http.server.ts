import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'http';
import type { AddressInfo } from 'net';

import { logger } from '@/utils/logger';
import { ExecutionWorkerRunner } from './execution-worker.runner';
import { WORKER_SETTINGS, type WorkerSettings } from './worker.config';

@Injectable()
export class WorkerHttpServer
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private server?: Server;

  constructor(
    private readonly runner: ExecutionWorkerRunner,
    @Inject(WORKER_SETTINGS) private readonly settings: WorkerSettings,
  ) {}

  async onApplicationBootstrap() {
    const server = createServer((request, response) =>
      this.handle(request, response),
    );

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.settings.port, () => resolve());
    });
    this.server = server;

    logger.info('Execution worker health endpoint listening', {
      port: this.port,
    });
  }

  get port() {
    return (this.server?.address() as AddressInfo | null)?.port;
  }

  async onApplicationShutdown() {
    const server = this.server;
    if (!server) return;

    this.server = undefined;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private handle(request: IncomingMessage, response: ServerResponse) {
    const path = request.url?.split('?')[0];

    if (request.method !== 'GET') {
      return send(response, 405, 'text/plain', 'Method Not Allowed');
    }
    if (path === '/health') {
      const health = this.runner.health();

      return send(
        response,
        health.status === 'ok' ? 200 : 503,
        'application/json',
        JSON.stringify(health),
      );
    }
    if (path === '/metrics') {
      return send(
        response,
        200,
        'text/plain; version=0.0.4; charset=utf-8',
        this.runner.metrics(),
      );
    }

    send(response, 404, 'text/plain', 'Not Found');
  }
}

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string,
) {
  response.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
  });
  response.end(body);
}
