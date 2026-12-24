import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { ExecutionModule } from '../modules/execution/execution.module';
import { MessagingModule } from '../modules/messaging/messaging.module';
import { ExecutionWorkerRunner } from './execution-worker.runner';
import { WorkerHttpServer } from './worker-http.server';
import { loadWorkerSettings, WORKER_SETTINGS } from './worker.config';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    MessagingModule,
    ExecutionModule,
  ],
  providers: [
    {
      provide: WORKER_SETTINGS,
      inject: [ConfigService],
      useFactory: loadWorkerSettings,
    },
    ExecutionWorkerRunner,
    WorkerHttpServer,
  ],
})
export class WorkerModule {}
