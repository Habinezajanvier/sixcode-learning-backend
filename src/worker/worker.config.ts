import { ConfigService } from '@nestjs/config';

export const WORKER_SETTINGS = Symbol('WORKER_SETTINGS');

export interface WorkerSettings {
  port: number;
  concurrency: number;
  shutdownTimeoutMs: number;
}

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadWorkerSettings(config: ConfigService): WorkerSettings {
  return {
    port: positiveInt(config.get('WORKER_PORT'), 3001),
    concurrency: positiveInt(config.get('WORKER_CONCURRENCY'), 4),
    shutdownTimeoutMs:
      positiveInt(config.get('WORKER_SHUTDOWN_TIMEOUT_SECONDS'), 120) * 1000,
  };
}
