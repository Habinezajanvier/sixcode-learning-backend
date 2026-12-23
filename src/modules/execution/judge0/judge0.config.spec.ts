import { ConfigService } from '@nestjs/config';

import { loadJudge0Settings } from './judge0.config';

describe('loadJudge0Settings', () => {
  it('uses local defaults', () => {
    expect(loadJudge0Settings(new ConfigService({}))).toEqual({
      baseUrl: 'http://localhost:2358',
      authHeader: 'X-Auth-Token',
      authToken: null,
      authzHeader: 'X-Auth-User',
      authzToken: null,
      requestTimeoutMs: 10000,
      languageCacheMs: 3_600_000,
    });
  });

  it('reads the environment', () => {
    expect(
      loadJudge0Settings(
        new ConfigService({
          JUDGE0_URL: ' https://judge0.example.com/ ',
          JUDGE0_AUTH_HEADER: 'X-RapidAPI-Key',
          JUDGE0_AUTH_TOKEN: 'key',
          JUDGE0_AUTHZ_TOKEN: 'admin',
          JUDGE0_REQUEST_TIMEOUT_MS: '5000',
          JUDGE0_LANGUAGE_CACHE_SECONDS: '60',
        }),
      ),
    ).toEqual({
      baseUrl: 'https://judge0.example.com',
      authHeader: 'X-RapidAPI-Key',
      authToken: 'key',
      authzHeader: 'X-Auth-User',
      authzToken: 'admin',
      requestTimeoutMs: 5000,
      languageCacheMs: 60_000,
    });
  });

  it('ignores invalid numbers', () => {
    expect(
      loadJudge0Settings(new ConfigService({ JUDGE0_REQUEST_TIMEOUT_MS: '-1' }))
        .requestTimeoutMs,
    ).toBe(10000);
  });
});
