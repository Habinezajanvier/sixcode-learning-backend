import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';

import { API_PREFIX } from '@/common/constants.common';

/** HMAC-SHA256 in base64url, always 43 characters. */
export const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const MIN_SECRET_LENGTH = 32;
const DEFAULT_TTL_SECONDS = 2 * 60 * 60;
const MAX_TTL_SECONDS = 24 * 60 * 60;
/** Where a missing secret is an error rather than replaced for the process. */
const SECRET_REQUIRED_ENVS = ['production', 'staging'];

export interface SignedFileLink {
  expires: number;
  signature: string;
  expiresAt: Date;
}

export interface SignedFileUrl {
  url: string;
  expiresAt: Date;
}

/**
 * Signs time-limited links to a file's content, for clients that cannot send
 * an Authorization header, such as `<video>` and `<track>` elements.
 *
 * A link names one file and an expiry (Unix seconds), so it can neither be
 * moved to another file nor extended. Anyone holding it can read the file
 * until it expires, so links are short-lived and never logged.
 */
export class FileUrlSigner {
  /**
   * @param baseUrl the API's public origin (`https://api.example.com`), or ''
   *   for links relative to the API's own origin.
   */
  constructor(
    private readonly secret: string,
    private readonly ttlSeconds: number,
    private readonly baseUrl = '',
    private readonly now: () => number = Date.now,
  ) {}

  /** A link to the file's content that needs no Authorization header. */
  url(fileId: string): SignedFileUrl {
    const { expires, signature, expiresAt } = this.sign(fileId);
    const query = new URLSearchParams({
      expires: String(expires),
      signature,
    });
    return {
      url: `${this.baseUrl}/${API_PREFIX}/files/${fileId}/signed-content?${query}`,
      expiresAt,
    };
  }

  sign(fileId: string): SignedFileLink {
    const expires = Math.floor(this.now() / 1000) + this.ttlSeconds;
    return {
      expires,
      signature: this.signatureFor(fileId, expires),
      expiresAt: new Date(expires * 1000),
    };
  }

  /** True when `signature` was made for this file and has not expired. */
  verify(fileId: string, expires: number, signature: string): boolean {
    if (!Number.isSafeInteger(expires) || !SIGNATURE_PATTERN.test(signature)) {
      return false;
    }
    if (expires * 1000 <= this.now()) return false;

    const expected = Buffer.from(this.signatureFor(fileId, expires));
    const given = Buffer.from(signature);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  private signatureFor(fileId: string, expires: number): string {
    return createHmac('sha256', this.secret)
      .update(`file-content:v1:${fileId.toLowerCase()}:${expires}`)
      .digest('base64url');
  }
}

/**
 * Builds the signer from `FILE_URL_SIGNING_SECRET` (at least 32 characters,
 * the same on every API instance), `FILE_SIGNED_URL_TTL_SECONDS` (2 hours by
 * default, at most 24) and `API_PUBLIC_URL`, the origin links start with. Outside production and staging a missing secret is
 * replaced by a random one, so links stop working when the process restarts.
 */
export function createFileUrlSigner(config: ConfigService): FileUrlSigner {
  const env = config.get<string>('NODE_ENV') ?? 'development';
  let secret = config.get<string>('FILE_URL_SIGNING_SECRET')?.trim() ?? '';

  if (!secret) {
    if (SECRET_REQUIRED_ENVS.includes(env)) {
      throw new Error(`FILE_URL_SIGNING_SECRET is required in ${env}`);
    }
    new Logger(FileUrlSigner.name).warn(
      'FILE_URL_SIGNING_SECRET is not set: signed file links last only until this process restarts',
    );
    secret = randomBytes(32).toString('base64url');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `FILE_URL_SIGNING_SECRET must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }

  const ttl = Number(config.get('FILE_SIGNED_URL_TTL_SECONDS'));
  const baseUrl = (config.get<string>('API_PUBLIC_URL') ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (baseUrl && !/^https?:\/\/[^/?#]+$/.test(baseUrl)) {
    throw new Error(
      'API_PUBLIC_URL must be an origin such as https://api.example.com',
    );
  }

  return new FileUrlSigner(
    secret,
    Number.isInteger(ttl) && ttl > 0
      ? Math.min(ttl, MAX_TTL_SECONDS)
      : DEFAULT_TTL_SECONDS,
    baseUrl,
  );
}
