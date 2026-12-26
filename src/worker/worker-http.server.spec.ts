import { ExecutionProvider } from '@/common/constants.common';
import { logger } from '@/utils/logger';
import {
  executionSettings,
  FakeExecutionProvider,
} from '../../test/support/execution';
import { InMemoryMessageBus } from '../../test/support/message-bus';
import {
  EXCHANGES,
  MESSAGE_VERSION,
  QUEUES,
} from '../modules/execution/execution-messages';
import { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { ExecutionWorkerRunner } from './execution-worker.runner';
import { WorkerHttpServer } from './worker-http.server';

describe('execution worker runner and health endpoint', () => {
  const settings = { port: 0, concurrency: 3, shutdownTimeoutMs: 1000 };
  let bus: InMemoryMessageBus;
  let runner: ExecutionWorkerRunner;
  let server: WorkerHttpServer;
  let provider: FakeExecutionProvider;

  const get = (path: string, method = 'GET') =>
    fetch(`http://127.0.0.1:${server.port}${path}`, { method });

  beforeEach(async () => {
    bus = new InMemoryMessageBus();
    provider = new FakeExecutionProvider();
    runner = new ExecutionWorkerRunner(
      new ExecutionProviderRegistry([provider]),
      bus,
      settings,
    );
    server = new WorkerHttpServer(runner, settings);
    await runner.onApplicationBootstrap();
    await server.onApplicationBootstrap();
  });

  afterEach(async () => {
    await server.onApplicationShutdown();
  });

  it('listens for cancellations and consumes jobs and cleanup requests', () => {
    expect([...bus.handlers.keys()]).toEqual([
      EXCHANGES.CANCELLATIONS,
      QUEUES.JOBS,
      QUEUES.CLEANUP,
    ]);
  });

  it('hands each message to the worker', async () => {
    const jobId = '11111111-1111-4111-8111-111111111111';
    await bus.handlers.get(EXCHANGES.CANCELLATIONS)!({
      version: MESSAGE_VERSION,
      jobId,
    });
    await bus.handlers.get(QUEUES.JOBS)!({
      version: MESSAGE_VERSION,
      jobId,
      submissionId: '22222222-2222-4222-8222-222222222222',
      correlationId: '33333333-3333-4333-8333-333333333333',
      attempt: 1,
      settings: executionSettings(),
      files: [{ path: 'main.py', content: 'print(1)' }],
      runs: [
        {
          position: 0,
          testCaseId: null,
          stdin: null,
          timeLimit: null,
          memoryLimit: null,
        },
      ],
    });
    await bus.handlers.get(QUEUES.CLEANUP)!({
      version: MESSAGE_VERSION,
      provider: ExecutionProvider.JUDGE0,
      references: ['run-1'],
    });

    expect(
      runner.worker.metrics.value('execution_worker_jobs_total', {
        outcome: 'cancelled',
        reason: 'none',
      }),
    ).toBe(1);
    expect(provider.submitted).toEqual([]);
    expect(provider.discarded).toEqual(['run-1']);
  });

  it('reports healthy while connected', async () => {
    const response = await get('/health');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: 'ok',
      workerId: runner.worker.workerId,
      rabbitmq: 'up',
      draining: false,
      jobsInProgress: 0,
    });
  });

  it('reports unavailable without RabbitMQ', async () => {
    bus.connected = false;

    const response = await get('/health');

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      status: 'unavailable',
      rabbitmq: 'down',
    });
  });

  it('stops consuming and reports draining on shutdown', async () => {
    await runner.onModuleDestroy();

    expect(bus.stopped).toBe(true);
    const response = await get('/health');
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ draining: true });
  });

  it('warns when it stops before its jobs finish', async () => {
    bus.drains = false;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      await runner.onModuleDestroy();

      expect(warn).toHaveBeenCalledWith(
        'Execution worker stopped before its jobs finished',
        expect.objectContaining({ jobsInProgress: 0 }),
      );
    } finally {
      warn.mockRestore();
    }
  });

  it('serves Prometheus metrics', async () => {
    const response = await get('/metrics');

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    const body = await response.text();
    expect(body).toContain('# TYPE execution_worker_jobs_total counter');
    expect(body).toContain('execution_worker_jobs_in_progress 0');
    expect(body).toContain('execution_worker_rabbitmq_connected 1');
  });

  it('answers nothing else', async () => {
    expect((await get('/')).status).toBe(404);
    expect((await get('/health', 'POST')).status).toBe(405);
  });
});
