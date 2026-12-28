import { applyDecorators, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';

import { RateLimitGuard } from '@/guards/rate-limit.guard';
import { RATE_LIMITS, type RateLimitName } from '../rate-limit.config';

export const RateLimit = (name: RateLimitName) =>
  applyDecorators(
    SkipThrottle(
      Object.fromEntries(
        Object.keys(RATE_LIMITS)
          .filter((other) => other !== name)
          .map((other) => [other, true]),
      ),
    ),
    UseGuards(RateLimitGuard),
  );
