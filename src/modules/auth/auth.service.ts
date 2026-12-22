import {
  BadGatewayException,
  HttpException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';

import type { AuthUser } from '@/types/auth';
import { LoginDto } from './dto/login.dto';

interface CachedUser {
  user: AuthUser;
  expiresAt: number;
}

const MAX_CACHED_SESSIONS = 5000;

@Injectable()
export class AuthService {
  private readonly baseUrl = (
    process.env.SIXCODE_API_URL ?? 'http://localhost:4000/api'
  ).replace(/\/+$/, '');
  private readonly timeoutMs = Number(
    process.env.SIXCODE_API_TIMEOUT_MS ?? 10000,
  );
  private readonly cacheTtlMs =
    Number(process.env.AUTH_CACHE_TTL_SECONDS ?? 60) * 1000;
  private readonly sessions = new Map<string, CachedUser>();

  login(dto: LoginDto) {
    return this.request<unknown>('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(dto),
    });
  }

  async authenticate(token: string): Promise<AuthUser> {
    const key = createHash('sha256').update(token).digest('hex');
    const cached = this.sessions.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached.user;

    const user = await this.request<AuthUser>('/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    }).catch((error: unknown) => {
      this.sessions.delete(key);
      if (error instanceof HttpException && error.getStatus() === 401) {
        throw new UnauthorizedException('Invalid or expired token');
      }
      throw error;
    });

    this.remember(key, user);
    return user;
  }

  private remember(key: string, user: AuthUser) {
    const now = Date.now();
    if (this.sessions.size >= MAX_CACHED_SESSIONS) {
      for (const [k, v] of this.sessions) {
        if (v.expiresAt <= now) this.sessions.delete(k);
      }
      if (this.sessions.size >= MAX_CACHED_SESSIONS) {
        this.sessions.delete(this.sessions.keys().next().value!);
      }
    }
    this.sessions.set(key, { user, expiresAt: now + this.cacheTtlMs });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new ServiceUnavailableException(
        'The SixCode platform is unreachable',
      );
    }

    const body = (await response.json().catch(() => null)) as
      (T & { error?: string }) | null;

    if (response.ok && body) return body;

    if (response.status >= 400 && response.status < 500) {
      throw new HttpException(
        body?.error ?? 'Request to the SixCode platform was rejected',
        response.status,
      );
    }

    throw new BadGatewayException('The SixCode platform failed to respond');
  }
}
