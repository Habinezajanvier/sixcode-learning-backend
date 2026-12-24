import type { ConfigService } from '@nestjs/config';

import { createFileUrlSigner, FileUrlSigner } from './file-url-signer';

const SECRET = 'a-test-secret-that-is-long-enough-to-use';
const FILE_ID = '9b2c4e6a-8d0f-4a1b-9c3d-5e7f9a1b3c5d';
const OTHER_FILE_ID = '1f3e5d7c-9b0a-4c2e-8d4f-6a8b0c2e4f6a';
const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);

function config(values: Record<string, string>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

describe('FileUrlSigner', () => {
  let clock: number;
  const signer = (secret = SECRET) =>
    new FileUrlSigner(secret, 600, 'https://api.example.com', () => clock);

  beforeEach(() => {
    clock = NOW;
  });

  it('builds a link that verifies until it expires', () => {
    const { url, expiresAt } = signer().url(FILE_ID);
    const link = new URL(url);
    const expires = Number(link.searchParams.get('expires'));
    const signature = link.searchParams.get('signature') ?? '';

    expect(link.origin + link.pathname).toBe(
      `https://api.example.com/api/v1/files/${FILE_ID}/signed-content`,
    );
    expect(expiresAt).toEqual(new Date(NOW + 600_000));
    expect(signer().verify(FILE_ID, expires, signature)).toBe(true);

    clock = NOW + 599_000;
    expect(signer().verify(FILE_ID, expires, signature)).toBe(true);
    clock = NOW + 600_000;
    expect(signer().verify(FILE_ID, expires, signature)).toBe(false);
  });

  it('refuses a link moved to another file, extended or signed with another secret', () => {
    const { expires, signature } = signer().sign(FILE_ID);

    expect(signer().verify(OTHER_FILE_ID, expires, signature)).toBe(false);
    expect(signer().verify(FILE_ID, expires + 3600, signature)).toBe(false);
    expect(
      signer('another-secret-that-is-also-long-enough').verify(
        FILE_ID,
        expires,
        signature,
      ),
    ).toBe(false);
  });

  it('refuses malformed input', () => {
    const { expires, signature } = signer().sign(FILE_ID);

    expect(signer().verify(FILE_ID, Number.NaN, signature)).toBe(false);
    expect(signer().verify(FILE_ID, expires, `${signature}x`)).toBe(false);
    expect(signer().verify(FILE_ID, expires, '')).toBe(false);
  });

  it('accepts the file id in any case', () => {
    const { expires, signature } = signer().sign(FILE_ID);

    expect(signer().verify(FILE_ID.toUpperCase(), expires, signature)).toBe(
      true,
    );
  });
});

describe('createFileUrlSigner', () => {
  it('requires a secret in production and staging', () => {
    for (const env of ['production', 'staging']) {
      expect(() => createFileUrlSigner(config({ NODE_ENV: env }))).toThrow(
        `FILE_URL_SIGNING_SECRET is required in ${env}`,
      );
    }
  });

  it('makes up a secret for the process elsewhere', () => {
    const signer = createFileUrlSigner(config({ NODE_ENV: 'test' }));
    const { expires, signature } = signer.sign(FILE_ID);

    expect(signer.verify(FILE_ID, expires, signature)).toBe(true);
  });

  it('refuses a short secret and a base URL that is not an origin', () => {
    expect(() =>
      createFileUrlSigner(config({ FILE_URL_SIGNING_SECRET: 'short' })),
    ).toThrow('at least 32 characters');
    expect(() =>
      createFileUrlSigner(
        config({
          FILE_URL_SIGNING_SECRET: SECRET,
          API_PUBLIC_URL: 'https://api.example.com/api/v1',
        }),
      ),
    ).toThrow('API_PUBLIC_URL must be an origin');
  });

  it('builds root-relative links without a base URL and caps the lifetime', () => {
    const signer = createFileUrlSigner(
      config({
        FILE_URL_SIGNING_SECRET: SECRET,
        FILE_SIGNED_URL_TTL_SECONDS: String(7 * 24 * 3600),
        API_PUBLIC_URL: '',
      }),
    );
    const { url, expiresAt } = signer.url(FILE_ID);

    expect(url).toMatch(
      new RegExp(
        `^/api/v1/files/${FILE_ID}/signed-content\\?expires=\\d+&signature=`,
      ),
    );
    expect(expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(
      24 * 3600 * 1000,
    );
  });
});
