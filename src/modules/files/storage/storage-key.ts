import { randomUUID } from 'crypto';
import { InvalidStorageKeyError } from './storage-provider';

const SEGMENT = '[a-z0-9](?:[a-z0-9._-]{0,126}[a-z0-9])?';
const SAFE_KEY = new RegExp(`^${SEGMENT}(?:/${SEGMENT}){0,15}$`);
const MAX_KEY_LENGTH = 512;

export function isSafeStorageKey(key: string): boolean {
  return (
    key.length <= MAX_KEY_LENGTH &&
    SAFE_KEY.test(key) &&
    !key.split('/').some((segment) => segment.includes('..'))
  );
}

export function assertSafeStorageKey(key: string): void {
  if (!isSafeStorageKey(key)) throw new InvalidStorageKeyError(key);
}

const UNATTACHED_PREFIX = 'unattached';

export function generateStorageKey(
  extension: string,
  target?: { resourceName: string; entityType: string },
): { key: string; name: string } {
  const prefix = target
    ? `${target.resourceName}/${target.entityType}`.toLowerCase()
    : UNATTACHED_PREFIX;
  const name = `${randomUUID()}.${extension}`;
  const key = `${prefix}/${name}`;

  assertSafeStorageKey(key);

  return { key, name };
}
