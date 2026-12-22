import { randomBytes, timingSafeEqual } from 'crypto';

export function generateInviteCode() {
  return randomBytes(18).toString('base64url');
}

export function inviteCodeMatches(
  expected: string | null,
  given: string | undefined,
) {
  if (!expected || !given) return false;

  const a = Buffer.from(expected);
  const b = Buffer.from(given);

  return a.length === b.length && timingSafeEqual(a, b);
}
