import { ConfigService } from '@nestjs/config';

export const RABBITMQ_SETTINGS = Symbol('RABBITMQ_SETTINGS');

export interface RabbitMqSettings {
  url: string;
  prefetch: number;
  deliveryLimit: number;
  publishTimeoutMs: number;
  heartbeatSeconds: number;
}

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadRabbitMqSettings(config: ConfigService): RabbitMqSettings {
  return {
    url:
      config.get<string>('RABBITMQ_URL') ||
      'amqp://sixcode:sixcode@localhost:5672',
    prefetch: positiveInt(config.get('RABBITMQ_PREFETCH'), 4),
    deliveryLimit: positiveInt(config.get('RABBITMQ_DELIVERY_LIMIT'), 5),
    publishTimeoutMs: positiveInt(
      config.get('RABBITMQ_PUBLISH_TIMEOUT_MS'),
      10000,
    ),
    heartbeatSeconds: positiveInt(config.get('RABBITMQ_HEARTBEAT_SECONDS'), 30),
  };
}
