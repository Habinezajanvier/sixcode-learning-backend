import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

import type { AuthUser } from '@/types/auth';

@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  protected getTracker(req: { user?: AuthUser; ip?: string }) {
    return req.user
      ? Promise.resolve(`user:${req.user.id}`)
      : super.getTracker(req);
  }

  protected generateKey(_context: unknown, tracker: string, name: string) {
    return `${name}:${tracker}`;
  }
}
