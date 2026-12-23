import 'dotenv/config';

import { NestFactory } from '@nestjs/core';

import { logger } from './utils/logger';
import { ExecutionWorkerRunner, WorkerModule } from './worker/worker.module';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);

  app.enableShutdownHooks();
  logger.info('Execution worker started', {
    workerId: app.get(ExecutionWorkerRunner).worker.workerId,
  });
}

void bootstrap();
