import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';

import { API_PREFIX } from './common/constants.common';
import { logger } from './utils/logger';

export function configureApp(app: NestExpressApplication) {
  app.setGlobalPrefix(API_PREFIX);
  if (process.env.TRUST_PROXY) {
    app.set('trust proxy', trustProxy(process.env.TRUST_PROXY));
  }
  app.useBodyParser('json', { limit: process.env.REQUEST_BODY_LIMIT ?? '5mb' });
  app.enableCors({ origin: process.env.CORS_ORIGIN ?? '*', credentials: true });
  app.enableShutdownHooks();
  app.use(logger.requestLogger);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  return app;
}

function trustProxy(value: string) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return /^\d+$/.test(value) ? Number(value) : value;
}
