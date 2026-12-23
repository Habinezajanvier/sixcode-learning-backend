import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { MESSAGE_BUS } from './message-bus';
import {
  loadRabbitMqSettings,
  RABBITMQ_SETTINGS,
  type RabbitMqSettings,
} from './rabbitmq.config';
import { RabbitMqService } from './rabbitmq.service';

@Global()
@Module({
  providers: [
    {
      provide: RABBITMQ_SETTINGS,
      inject: [ConfigService],
      useFactory: loadRabbitMqSettings,
    },
    {
      provide: RabbitMqService,
      inject: [RABBITMQ_SETTINGS],
      useFactory: (settings: RabbitMqSettings) => new RabbitMqService(settings),
    },
    { provide: MESSAGE_BUS, useExisting: RabbitMqService },
  ],
  exports: [MESSAGE_BUS, RabbitMqService],
})
export class MessagingModule {}
