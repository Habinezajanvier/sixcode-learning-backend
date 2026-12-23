import { ConfigService } from '@nestjs/config';

export const JUDGE0_SETTINGS = Symbol('JUDGE0_SETTINGS');

export interface Judge0Settings {
  baseUrl: string;
  authHeader: string;
  authToken: string | null;
  authzHeader: string;
  authzToken: string | null;
  requestTimeoutMs: number;
  languageCacheMs: number;
}

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadJudge0Settings(config: ConfigService): Judge0Settings {
  return {
    baseUrl: (config.get<string>('JUDGE0_URL') || 'http://localhost:2358')
      .trim()
      .replace(/\/+$/, ''),
    authHeader: config.get<string>('JUDGE0_AUTH_HEADER') || 'X-Auth-Token',
    authToken: config.get<string>('JUDGE0_AUTH_TOKEN') || null,
    authzHeader: config.get<string>('JUDGE0_AUTHZ_HEADER') || 'X-Auth-User',
    authzToken: config.get<string>('JUDGE0_AUTHZ_TOKEN') || null,
    requestTimeoutMs: positiveInt(
      config.get('JUDGE0_REQUEST_TIMEOUT_MS'),
      10000,
    ),
    languageCacheMs:
      positiveInt(config.get('JUDGE0_LANGUAGE_CACHE_SECONDS'), 3600) * 1000,
  };
}
