export const MESSAGE_BUS = Symbol('MESSAGE_BUS');

export interface PublishOptions {
  messageId: string;
  correlationId?: string;
}

export type MessageHandler = (body: unknown) => Promise<void>;

export interface MessageBus {
  publish(
    queue: string,
    message: object,
    options: PublishOptions,
  ): Promise<void>;
  consume(
    queue: string,
    handler: MessageHandler,
    prefetch?: number,
  ): Promise<void>;
  broadcast(
    exchange: string,
    message: object,
    options: PublishOptions,
  ): Promise<void>;
  subscribe(exchange: string, handler: MessageHandler): Promise<void>;
  isConnected(): boolean;
  stopConsuming(timeoutMs: number): Promise<boolean>;
}
