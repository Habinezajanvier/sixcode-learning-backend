import { ConfigService } from '@nestjs/config';

import { loadWorkerSettings } from './worker.config';

describe('loadWorkerSettings', () => {
  it('uses defaults', () => {
    expect(loadWorkerSettings(new ConfigService({}))).toEqual({
      port: 3001,
      concurrency: 4,
      shutdownTimeoutMs: 120_000,
    });
  });

  it('reads the environment and ignores invalid values', () => {
    expect(
      loadWorkerSettings(
        new ConfigService({
          WORKER_PORT: '9100',
          WORKER_CONCURRENCY: '0',
          WORKER_SHUTDOWN_TIMEOUT_SECONDS: '30',
        }),
      ),
    ).toEqual({ port: 9100, concurrency: 4, shutdownTimeoutMs: 30_000 });
  });
});
