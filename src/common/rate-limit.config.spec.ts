import { ConfigService } from '@nestjs/config';

import { loadRateLimits } from './rate-limit.config';

const limits = (values: Record<string, unknown>) => {
  const options = loadRateLimits(new ConfigService(values));
  return Array.isArray(options) ? options : options.throttlers;
};

describe('loadRateLimits', () => {
  it('limits each action per minute by default', () => {
    expect(limits({})).toEqual([
      { name: 'login', ttl: 60_000, limit: 10 },
      { name: 'registration', ttl: 60_000, limit: 10 },
      { name: 'submissions', ttl: 60_000, limit: 30 },
    ]);
  });

  it('reads each limit, ignoring values that are not positive whole numbers', () => {
    expect(
      limits({
        RATE_LIMIT_LOGIN_PER_MINUTE: '5',
        RATE_LIMIT_REGISTRATION_PER_MINUTE: '0',
        RATE_LIMIT_SUBMISSIONS_PER_MINUTE: '60',
      }).map(({ limit }) => limit),
    ).toEqual([5, 10, 60]);
  });
});
