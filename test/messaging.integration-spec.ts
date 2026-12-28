import { randomUUID } from 'crypto';
import amqplib, { type Channel, type ChannelModel } from 'amqplib';

import { InvalidMessageError } from '@/modules/execution/execution-messages';
import {
  deadLetterQueue,
  RabbitMqService,
} from '@/modules/messaging/rabbitmq.service';

const url =
  process.env.RABBITMQ_URL_TEST ?? 'amqp://sixcode:sixcode@localhost:5672';

async function until<T>(
  read: () => Promise<T | undefined> | T | undefined,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error('Timed out waiting for RabbitMQ');
}

jest.setTimeout(30_000);

describe('RabbitMQ messaging', () => {
  const queue = `test.${randomUUID()}`;
  let service: RabbitMqService;
  let connection: ChannelModel;
  let inspector: Channel;

  const take = (name: string) =>
    until(
      async () => (await inspector.get(name, { noAck: true })) || undefined,
    );

  const kinds = (bodies: unknown[], kind: string) =>
    bodies.filter((body) => (body as { kind: string }).kind === kind).length;

  beforeAll(async () => {
    service = new RabbitMqService(
      {
        url,
        prefetch: 1,
        deliveryLimit: 2,
        publishTimeoutMs: 5000,
        heartbeatSeconds: 30,
      },
      [queue],
    );
    await service.waitForConnect();
    connection = await amqplib.connect(url);
    inspector = await connection.createChannel();
  });

  afterAll(async () => {
    await service?.close();
    await inspector?.deleteQueue(queue);
    await inspector?.deleteQueue(deadLetterQueue(queue));
    await connection?.close();
  });

  it('declares a durable quorum queue with a dead-letter queue', async () => {
    await expect(inspector.checkQueue(queue)).resolves.toMatchObject({ queue });
    await expect(
      inspector.checkQueue(deadLetterQueue(queue)),
    ).resolves.toMatchObject({ queue: deadLetterQueue(queue) });
  });

  it('publishes persistent JSON messages with their ids', async () => {
    await service.publish(
      queue,
      { hello: 'world' },
      { messageId: 'm-1', correlationId: 'c-1' },
    );

    const message = await take(queue);

    expect(JSON.parse(message.content.toString())).toEqual({ hello: 'world' });
    expect(message.properties).toMatchObject({
      messageId: 'm-1',
      correlationId: 'c-1',
      deliveryMode: 2,
      contentType: 'application/json',
    });
  });

  it('acknowledges handled messages, redelivers failures and dead-letters them past the limit', async () => {
    const seen: unknown[] = [];

    await service.consume(queue, (body) => {
      seen.push(body);
      const { kind } = body as { kind: string };
      if (kind === 'invalid') {
        return Promise.reject(new InvalidMessageError(['bad']));
      }
      if (kind === 'flaky') return Promise.reject(new Error('database down'));
      return Promise.resolve();
    });

    await service.publish(queue, { kind: 'ok' }, { messageId: 'ok' });
    await service.publish(queue, { kind: 'invalid' }, { messageId: 'invalid' });
    await service.publish(queue, { kind: 'flaky' }, { messageId: 'flaky' });

    const dead: string[] = [];
    await until(async () => {
      const message = await inspector.get(deadLetterQueue(queue), {
        noAck: true,
      });
      if (message) dead.push(String(message.properties.messageId));
      return dead.length >= 2 ? true : undefined;
    });

    expect(dead.sort()).toEqual(['flaky', 'invalid']);
    expect(kinds(seen, 'ok')).toBe(1);
    expect(kinds(seen, 'invalid')).toBe(1);
    expect(kinds(seen, 'flaky')).toBe(2);
  });

  it('dead-letters a message that is not JSON', async () => {
    inspector.sendToQueue(queue, Buffer.from('not json'), {
      messageId: 'garbage',
    });

    const message = await take(deadLetterQueue(queue));

    expect(message.properties.messageId).toBe('garbage');
  });

  it('reports the messages waiting in its dead-letter queues', async () => {
    await inspector.purgeQueue(deadLetterQueue(queue));
    expect(await service.checkDeadLetters()).toEqual({});

    for (const messageId of ['first', 'second']) {
      inspector.sendToQueue(queue, Buffer.from('not json'), { messageId });
    }

    await expect(
      until(async () => {
        const waiting = await service.checkDeadLetters();
        return waiting[deadLetterQueue(queue)] === 2 ? waiting : undefined;
      }),
    ).resolves.toEqual({ [deadLetterQueue(queue)]: 2 });
  });
});

describe('RabbitMQ draining', () => {
  const queue = `test.${randomUUID()}`;
  let service: RabbitMqService;
  let connection: ChannelModel;
  let inspector: Channel;

  beforeAll(async () => {
    service = new RabbitMqService(
      {
        url,
        prefetch: 1,
        deliveryLimit: 5,
        publishTimeoutMs: 5000,
        heartbeatSeconds: 30,
      },
      [queue],
    );
    await service.waitForConnect();
    connection = await amqplib.connect(url);
    inspector = await connection.createChannel();
  });

  afterAll(async () => {
    await service?.close();
    await inspector?.deleteQueue(queue);
    await inspector?.deleteQueue(deadLetterQueue(queue));
    await connection?.close();
  });

  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));

  it('reports the connection', () => {
    expect(service.isConnected()).toBe(true);
  });

  it('waits for running handlers, then takes no more messages', async () => {
    const seen: string[] = [];
    let release!: () => void;

    await service.consume(queue, (body) => {
      seen.push((body as { kind: string }).kind);
      return new Promise<void>((resolve) => (release = resolve));
    });
    await service.publish(queue, { kind: 'first' }, { messageId: 'first' });
    await until(() => (seen.length ? true : undefined));

    let stopped: boolean | undefined;
    const stopping = service.stopConsuming(10_000).then((drained) => {
      stopped = drained;
      return drained;
    });
    await sleep(300);
    expect(stopped).toBeUndefined();

    release();
    await expect(stopping).resolves.toBe(true);

    await service.publish(queue, { kind: 'second' }, { messageId: 'second' });
    await sleep(500);

    expect(seen).toEqual(['first']);
    await expect(inspector.checkQueue(queue)).resolves.toMatchObject({
      messageCount: 1,
      consumerCount: 0,
    });
  });

  it('gives up waiting after the timeout', async () => {
    let started = false;

    await service.consume(queue, () => {
      started = true;
      return new Promise<void>(() => undefined);
    });
    await until(() => (started ? true : undefined));

    await expect(service.stopConsuming(200)).resolves.toBe(false);
  });
});

describe('RabbitMQ broadcasts', () => {
  const exchange = `test.${randomUUID()}`;
  const settings = {
    url,
    prefetch: 1,
    deliveryLimit: 2,
    publishTimeoutMs: 5000,
    heartbeatSeconds: 30,
  };
  const services: RabbitMqService[] = [];
  let connection: ChannelModel;
  let inspector: Channel;

  beforeAll(async () => {
    for (let index = 0; index < 3; index++) {
      const service = new RabbitMqService(settings, [], [exchange]);
      await service.waitForConnect();
      services.push(service);
    }
    connection = await amqplib.connect(url);
    inspector = await connection.createChannel();
  });

  afterAll(async () => {
    for (const service of services) await service.close();
    await inspector?.deleteExchange(exchange);
    await connection?.close();
  });

  it('delivers a broadcast to every subscriber', async () => {
    const [publisher, ...subscribers] = services;
    const seen = subscribers.map(() => [] as unknown[]);

    for (const [index, subscriber] of subscribers.entries()) {
      await subscriber.subscribe(exchange, (body) => {
        seen[index].push(body);
        return Promise.resolve();
      });
    }
    await publisher.broadcast(exchange, { jobId: 'j-1' }, { messageId: 'b-1' });

    await until(() =>
      seen.every((bodies) => bodies.length) ? true : undefined,
    );
    expect(seen).toEqual([[{ jobId: 'j-1' }], [{ jobId: 'j-1' }]]);
  });
});
