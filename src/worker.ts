import 'dotenv/config';

import { NestFactory } from '@nestjs/core';

import { logger } from './utils/logger';
import { ExecutionWorkerRunner } from './worker/execution-worker.runner';
import { WorkerModule } from './worker/worker.module';

process.on('unhandledRejection', (reason) =>
  logger.error(reason, { context: 'worker' }),
);

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(WorkerModule);

  app.enableShutdownHooks();
  logger.info('Execution worker started', {
    workerId: app.get(ExecutionWorkerRunner).worker.workerId,
  });
}

bootstrap().catch((error: unknown) => {
  logger.error(error, { context: 'worker' });
  process.exit(1);
});
