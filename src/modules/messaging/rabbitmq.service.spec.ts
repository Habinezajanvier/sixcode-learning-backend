import type { ConsumeMessage } from 'amqplib';

import { deadLetterQueue, deliveryAttempt } from './rabbitmq.service';

const message = (headers?: Record<string, unknown>) =>
  ({ properties: { headers } }) as unknown as ConsumeMessage;

describe('deliveryAttempt', () => {
  it('counts the first delivery as attempt one', () => {
    expect(deliveryAttempt(message())).toBe(1);
    expect(deliveryAttempt(message({}))).toBe(1);
  });

  it('counts requeued deliveries from the acquired count', () => {
    expect(deliveryAttempt(message({ 'x-acquired-count': 2 }))).toBe(3);
  });

  it('uses the larger of the delivery and acquired counts', () => {
    expect(
      deliveryAttempt(
        message({ 'x-delivery-count': 4, 'x-acquired-count': 1 }),
      ),
    ).toBe(5);
  });

  it('ignores unreadable counts', () => {
    expect(deliveryAttempt(message({ 'x-acquired-count': 'many' }))).toBe(1);
  });
});

describe('deadLetterQueue', () => {
  it('names the dead-letter queue after the queue', () => {
    expect(deadLetterQueue('execution.jobs')).toBe('execution.jobs.dead');
  });
});
