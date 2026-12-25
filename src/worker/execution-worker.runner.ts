import {
  Inject,
  Injectable,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';

import { logger } from '@/utils/logger';
import { EXCHANGES, QUEUES } from '../modules/execution/execution-messages';
import { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { MESSAGE_BUS, type MessageBus } from '../modules/messaging/message-bus';
import { ExecutionWorker } from './execution-worker';
import { WORKER_SETTINGS, type WorkerSettings } from './worker.config';

const CLEANUP_PREFETCH = 10;

export interface WorkerHealth {
  status: 'ok' | 'unavailable';
  workerId: string;
  uptime: number;
  timestamp: string;
  rabbitmq: 'up' | 'down';
  draining: boolean;
  jobsInProgress: number;
}

@Injectable()
export class ExecutionWorkerRunner
  implements OnApplicationBootstrap, OnModuleDestroy
{
  readonly worker: ExecutionWorker;
  private draining = false;

  constructor(
    registry: ExecutionProviderRegistry,
    @Inject(MESSAGE_BUS) private readonly bus: MessageBus,
    @Inject(WORKER_SETTINGS) private readonly settings: WorkerSettings,
  ) {
    this.worker = new ExecutionWorker(registry, bus);
  }

  async onApplicationBootstrap() {
    await this.bus.subscribe(EXCHANGES.CANCELLATIONS, (body) =>
      this.worker.handleCancellation(body),
    );
    await this.bus.consume(
      QUEUES.JOBS,
      (body) => this.worker.handleJob(body),
      this.settings.concurrency,
    );
    await this.bus.consume(
      QUEUES.CLEANUP,
      (body) => this.worker.handleCleanup(body),
      CLEANUP_PREFETCH,
    );
  }

  async onModuleDestroy() {
    this.draining = true;
    const { workerId, metrics } = this.worker;

    logger.info('Execution worker draining', {
      workerId,
      jobsInProgress: metrics.jobsInProgress,
    });

    const drained = await this.bus.stopConsuming(
      this.settings.shutdownTimeoutMs,
    );

    if (drained) {
      logger.info('Execution worker drained', { workerId });
    } else {
      logger.warn('Execution worker stopped before its jobs finished', {
        workerId,
        jobsInProgress: metrics.jobsInProgress,
      });
    }
  }

  health(): WorkerHealth {
    const connected = this.bus.isConnected();

    return {
      status: connected && !this.draining ? 'ok' : 'unavailable',
      workerId: this.worker.workerId,
      uptime: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      rabbitmq: connected ? 'up' : 'down',
      draining: this.draining,
      jobsInProgress: this.worker.metrics.jobsInProgress,
    };
  }

  metrics() {
    return this.worker.metrics.render(this.bus.isConnected());
  }
}
