import {
  BadRequestException,
  ExecutionContext,
  createParamDecorator,
} from '@nestjs/common';
import type { IncomingHttpHeaders } from 'http';

export const IDEMPOTENCY_KEY_HEADER = 'idempotency-key';

export function parseIdempotencyKey(
  value: string | string[] | undefined,
): string | undefined {
  if (value === undefined) return undefined;

  const key = (Array.isArray(value) ? value[0] : value).trim();
  if (!key || key.length > 255) {
    throw new BadRequestException(
      'The Idempotency-Key header must be 1 to 255 characters',
    );
  }

  return key;
}

export const IdempotencyKey = createParamDecorator(
  (_: unknown, context: ExecutionContext) => {
    const { headers } = context
      .switchToHttp()
      .getRequest<{ headers: IncomingHttpHeaders }>();

    return parseIdempotencyKey(headers[IDEMPOTENCY_KEY_HEADER]);
  },
);
