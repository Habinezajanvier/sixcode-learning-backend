import type {
  MessageBus,
  MessageHandler,
  PublishOptions,
} from '@/modules/messaging/message-bus';

export interface PublishedMessage {
  queue: string;
  message: Record<string, unknown>;
  options: PublishOptions;
}

export class InMemoryMessageBus implements MessageBus {
  readonly published: PublishedMessage[] = [];
  readonly handlers = new Map<string, MessageHandler>();
  failPublishing = false;

  publish(queue: string, message: object, options: PublishOptions) {
    if (this.failPublishing) {
      return Promise.reject(new Error('RabbitMQ is unavailable'));
    }

    this.published.push({
      queue,
      message: JSON.parse(JSON.stringify(message)) as Record<string, unknown>,
      options,
    });
    return Promise.resolve();
  }

  consume(queue: string, handler: MessageHandler) {
    this.handlers.set(queue, handler);
    return Promise.resolve();
  }

  on(queue: string) {
    return this.published
      .filter((entry) => entry.queue === queue)
      .map((entry) => entry.message);
  }

  clear() {
    this.published.length = 0;
  }
}
