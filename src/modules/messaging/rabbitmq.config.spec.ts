import { ConfigService } from '@nestjs/config';

import { loadRabbitMqSettings } from './rabbitmq.config';

const load = (values: Record<string, unknown>) =>
  loadRabbitMqSettings(new ConfigService({ RABBITMQ_URL: '', ...values }));

describe('loadRabbitMqSettings', () => {
  it('falls back to the local broker in development', () => {
    expect(load({ NODE_ENV: 'development' })).toEqual({
      url: 'amqp://sixcode:sixcode@localhost:5672',
      prefetch: 4,
      deliveryLimit: 5,
      publishTimeoutMs: 10000,
      heartbeatSeconds: 30,
    });
  });

  it('refuses to fall back to the default credentials in production', () => {
    expect(() => load({ NODE_ENV: 'production' })).toThrow(
      'RABBITMQ_URL must be set in production',
    );
  });

  it('uses the configured broker', () => {
    expect(
      load({
        NODE_ENV: 'production',
        RABBITMQ_URL: 'amqp://api:secret@broker:5672',
      }).url,
    ).toBe('amqp://api:secret@broker:5672');
  });
});
