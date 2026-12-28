import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import { randomUUID } from 'crypto';
import amqp, {
  type AmqpConnectionManager,
  type ChannelWrapper,
} from 'amqp-connection-manager';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';

import { logger } from '@/utils/logger';
import {
  EXCHANGES,
  InvalidMessageError,
  QUEUES,
} from '../execution/execution-messages';
import type { MessageBus, MessageHandler, PublishOptions } from './message-bus';
import { RABBITMQ_SETTINGS, type RabbitMqSettings } from './rabbitmq.config';

export function deadLetterQueue(queue: string) {
  return `${queue}.dead`;
}

export function deliveryAttempt(message: ConsumeMessage) {
  const headers = message.properties.headers ?? {};
  const previous = Math.max(
    Number(headers['x-delivery-count'] ?? 0),
    Number(headers['x-acquired-count'] ?? 0),
  );

  return (Number.isFinite(previous) ? previous : 0) + 1;
}

@Injectable()
export class RabbitMqService implements MessageBus, OnApplicationShutdown {
  private readonly connection: AmqpConnectionManager;
  private readonly channel: ChannelWrapper;
  private inFlight = 0;
  private readonly idleWaiters = new Set<() => void>();

  constructor(
    @Inject(RABBITMQ_SETTINGS) private readonly settings: RabbitMqSettings,
    private readonly queues: string[] = Object.values(QUEUES),
    private readonly exchanges: string[] = Object.values(EXCHANGES),
  ) {
    this.connection = amqp.connect([settings.url], {
      heartbeatIntervalInSeconds: settings.heartbeatSeconds,
    });
    this.connection.on('disconnect', ({ err }) =>
      logger.warn('RabbitMQ disconnected', { error: err?.message }),
    );
    this.channel = this.connection.createChannel({
      json: true,
      confirm: true,
      publishTimeout: settings.publishTimeoutMs,
      setup: (channel: ConfirmChannel) => this.declareQueues(channel),
    });
  }

  async publish(queue: string, message: object, options: PublishOptions) {
    await this.channel.sendToQueue(queue, message, {
      persistent: true,
      contentType: 'application/json',
      messageId: options.messageId,
      correlationId: options.correlationId,
    });
  }

  async consume(queue: string, handler: MessageHandler, prefetch?: number) {
    await this.channel.consume(
      queue,
      (message) => void this.deliver(message, handler),
      { prefetch: prefetch ?? this.settings.prefetch },
    );
  }

  async broadcast(exchange: string, message: object, options: PublishOptions) {
    await this.channel.publish(exchange, '', message, {
      contentType: 'application/json',
      messageId: options.messageId,
      correlationId: options.correlationId,
    });
  }

  async subscribe(exchange: string, handler: MessageHandler) {
    const queue = `${exchange}.${randomUUID()}`;

    await this.channel.addSetup(async (channel: ConfirmChannel) => {
      await channel.assertQueue(queue, { exclusive: true, autoDelete: true });
      await channel.bindQueue(queue, exchange, '');
    });
    await this.consume(queue, handler);
  }

  async checkDeadLetters() {
    const waiting: Record<string, number> = {};
    for (const queue of this.queues) {
      const { messageCount } = await this.channel.checkQueue(
        deadLetterQueue(queue),
      );
      if (messageCount) waiting[deadLetterQueue(queue)] = messageCount;
    }

    if (Object.keys(waiting).length) {
      logger.warn('Messages are waiting in dead-letter queues', waiting);
    }
    return waiting;
  }

  waitForConnect() {
    return this.channel.waitForConnect();
  }

  isConnected() {
    return this.connection.isConnected();
  }

  async stopConsuming(timeoutMs: number) {
    await this.channel.cancelAll();
    if (!this.inFlight) return true;

    let release!: () => void;
    const idle = new Promise<boolean>((resolve) => {
      release = () => resolve(true);
      this.idleWaiters.add(release);
    });
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });

    try {
      return await Promise.race([idle, timeout]);
    } finally {
      clearTimeout(timer);
      this.idleWaiters.delete(release);
    }
  }

  async close() {
    await this.channel.close();
    await this.connection.close();
  }

  onApplicationShutdown() {
    return this.close();
  }

  private async deliver(message: ConsumeMessage, handler: MessageHandler) {
    this.inFlight++;
    try {
      await this.handle(message, handler);
    } finally {
      this.inFlight--;
      if (!this.inFlight) this.idleWaiters.forEach((release) => release());
    }
  }

  private async handle(message: ConsumeMessage, handler: MessageHandler) {
    let body: unknown;
    try {
      body = JSON.parse(message.content.toString('utf8'));
    } catch {
      logger.warn('Dead-lettering a message that is not JSON', {
        messageId: message.properties.messageId,
      });
      this.channel.nack(message, false, false);
      return;
    }

    try {
      await handler(body);
      this.channel.ack(message);
    } catch (error) {
      const requeue =
        !(error instanceof InvalidMessageError) &&
        deliveryAttempt(message) < this.settings.deliveryLimit;

      logger.error(error, {
        queue: message.fields.routingKey,
        messageId: message.properties.messageId,
        correlationId: message.properties.correlationId,
        requeue,
      });
      this.channel.nack(message, false, requeue);
    }
  }

  private async declareQueues(channel: ConfirmChannel) {
    for (const exchange of this.exchanges) {
      await channel.assertExchange(exchange, 'fanout', { durable: true });
    }

    for (const queue of this.queues) {
      await channel.assertQueue(deadLetterQueue(queue), {
        durable: true,
        arguments: { 'x-queue-type': 'quorum' },
      });
      await channel.assertQueue(queue, {
        durable: true,
        arguments: {
          'x-queue-type': 'quorum',
          'x-delivery-limit': this.settings.deliveryLimit,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': deadLetterQueue(queue),
        },
      });
    }
  }
}
