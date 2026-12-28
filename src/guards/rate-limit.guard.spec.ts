import { Controller, type INestApplication, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';

import { Public } from '@/common/decorators/public.decorator';
import { RateLimit } from '@/common/decorators/rate-limit.decorator';
import { HttpExceptionFilter } from '@/common/http-exception.filter';
import { loadRateLimits } from '@/common/rate-limit.config';
import { AuthGuard } from '@/guards/auth.guard';
import { AuthService } from '@/modules/auth/auth.service';

@Controller()
class LimitedController {
  @Public()
  @RateLimit('login')
  @Post('login')
  login() {
    return 'ok';
  }

  @RateLimit('submissions')
  @Post('practice')
  practice() {
    return 'ok';
  }

  @RateLimit('submissions')
  @Post('contest')
  contest() {
    return 'ok';
  }

  @Post('unlimited')
  unlimited() {
    return 'ok';
  }
}

describe('rate limits over HTTP', () => {
  let app: INestApplication;

  const post = (path: string, token?: string) => {
    const call = request(app.getHttpServer()).post(`/${path}`);
    return token ? call.set('Authorization', `Bearer ${token}`) : call;
  };
  const statuses = async (count: number, path: string, token?: string) => {
    const seen: number[] = [];
    for (let i = 0; i < count; i++) seen.push((await post(path, token)).status);
    return seen;
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot(
          loadRateLimits(
            new ConfigService({
              RATE_LIMIT_LOGIN_PER_MINUTE: '2',
              RATE_LIMIT_SUBMISSIONS_PER_MINUTE: '3',
            }),
          ),
        ),
      ],
      controllers: [LimitedController],
      providers: [
        {
          provide: AuthService,
          useValue: {
            authenticate: (token: string) =>
              Promise.resolve({ id: token, roles: [] }),
          },
        },
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('limits a public route by address', async () => {
    expect(await statuses(3, 'login')).toEqual([201, 201, 429]);
  });

  it('explains the refusal and when to retry', async () => {
    await statuses(2, 'login');
    const refused = await post('login');

    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({
      success: false,
      error: {
        statusCode: 429,
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many requests. Try again in a minute',
      },
    });
    expect(Number(refused.headers['retry-after-login'])).toBeGreaterThan(0);
  });

  it('limits an authenticated route per user, not per address', async () => {
    expect(await statuses(4, 'practice', 'ada')).toEqual([201, 201, 201, 429]);
    expect(await statuses(1, 'practice', 'bob')).toEqual([201]);
  });

  it('shares one budget across the routes of a limit', async () => {
    await statuses(2, 'practice', 'ada');

    expect(await statuses(2, 'contest', 'ada')).toEqual([201, 429]);
  });

  it('leaves the other limits and unmarked routes alone', async () => {
    await statuses(3, 'practice', 'ada');

    expect(await statuses(5, 'unlimited', 'ada')).toEqual([
      201, 201, 201, 201, 201,
    ]);
  });
});
