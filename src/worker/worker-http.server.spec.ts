import { FakeExecutionProvider } from '../../test/support/execution';
import { InMemoryMessageBus } from '../../test/support/message-bus';
import { EXCHANGES, QUEUES } from '../modules/execution/execution-messages';
import { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { ExecutionWorkerRunner } from './execution-worker.runner';
import { WorkerHttpServer } from './worker-http.server';

describe('execution worker runner and health endpoint', () => {
  const settings = { port: 0, concurrency: 3, shutdownTimeoutMs: 1000 };
  let bus: InMemoryMessageBus;
  let runner: ExecutionWorkerRunner;
  let server: WorkerHttpServer;

  const get = (path: string, method = 'GET') =>
    fetch(`http://127.0.0.1:${server.port}${path}`, { method });

  beforeEach(async () => {
    bus = new InMemoryMessageBus();
    runner = new ExecutionWorkerRunner(
      new ExecutionProviderRegistry([new FakeExecutionProvider()]),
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
