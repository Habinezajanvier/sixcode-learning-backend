import 'dotenv/config';

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app.module';
import { API_PREFIX } from './common/constants.common';
import { logger } from './utils/logger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const port = Number(process.env.PORT ?? 3000);

  app.setGlobalPrefix(API_PREFIX);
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

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('Sixcode Learning API')
      .setDescription('Learning platform for developers')
      .setVersion('1.0')
      .addBearerAuth()
      .addSecurityRequirements('bearer')
      .build();

    SwaggerModule.setup(
      'api/docs',
      app,
      SwaggerModule.createDocument(app, config),
    );
  }

  await app.listen(port);
  logger.info(`API listening on http://localhost:${port}/api/v1`);
}

void bootstrap();
