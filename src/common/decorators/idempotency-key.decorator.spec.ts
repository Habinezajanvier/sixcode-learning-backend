import { BadRequestException } from '@nestjs/common';

import { parseIdempotencyKey } from './idempotency-key.decorator';

describe('parseIdempotencyKey', () => {
  it('is optional', () => {
    expect(parseIdempotencyKey(undefined)).toBeUndefined();
  });

  it('trims the key and takes the first of repeated headers', () => {
    expect(parseIdempotencyKey('  abc  ')).toBe('abc');
    expect(parseIdempotencyKey(['first', 'second'])).toBe('first');
  });

  it.each([[''], ['   '], ['x'.repeat(256)]])(
    'rejects an empty or overlong key',
    (value) => {
      expect(() => parseIdempotencyKey(value)).toThrow(BadRequestException);
    },
  );
});
