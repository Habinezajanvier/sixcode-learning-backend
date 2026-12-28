import { ConfigService } from '@nestjs/config';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';

export const RATE_LIMITS = {
  login: ['RATE_LIMIT_LOGIN_PER_MINUTE', 10],
  registration: ['RATE_LIMIT_REGISTRATION_PER_MINUTE', 10],
  submissions: ['RATE_LIMIT_SUBMISSIONS_PER_MINUTE', 30],
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

const MINUTE_MS = 60_000;

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadRateLimits(config: ConfigService): ThrottlerModuleOptions {
  return {
    errorMessage: 'Too many requests. Try again in a minute',
    throttlers: Object.entries(RATE_LIMITS).map(([name, [key, fallback]]) => ({
      name,
      ttl: MINUTE_MS,
      limit: positiveInt(config.get(key), fallback),
    })),
  };
}
