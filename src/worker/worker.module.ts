import {
  Inject,
  Injectable,
  Module,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { QUEUES } from '../modules/execution/execution-messages';
import { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { ExecutionModule } from '../modules/execution/execution.module';
import { MESSAGE_BUS, type MessageBus } from '../modules/messaging/message-bus';
import { MessagingModule } from '../modules/messaging/messaging.module';
import { ExecutionWorker } from './execution-worker';

const CLEANUP_PREFETCH = 10;

@Injectable()
export class ExecutionWorkerRunner implements OnApplicationBootstrap {
  readonly worker: ExecutionWorker;

  constructor(
    registry: ExecutionProviderRegistry,
    @Inject(MESSAGE_BUS) private readonly bus: MessageBus,
  ) {
    this.worker = new ExecutionWorker(registry, bus);
  }

  async onApplicationBootstrap() {
    await this.bus.consume(QUEUES.JOBS, (body) => this.worker.handleJob(body));
    await this.bus.consume(
      QUEUES.CLEANUP,
      (body) => this.worker.handleCleanup(body),
      CLEANUP_PREFETCH,
    );
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MessagingModule,
    ExecutionModule,
  ],
  providers: [ExecutionWorkerRunner],
})
export class WorkerModule {}
