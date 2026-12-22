import { generateInviteCode, inviteCodeMatches } from './contest-invites';

describe('contest invites', () => {
  it('generates distinct url-safe codes', () => {
    const codes = new Set(Array.from({ length: 50 }, generateInviteCode));

    expect(codes.size).toBe(50);
    for (const code of codes) expect(code).toMatch(/^[\w-]{24}$/);
  });

  it('matches only the exact code', () => {
    const code = generateInviteCode();

    expect(inviteCodeMatches(code, code)).toBe(true);
    expect(inviteCodeMatches(code, code.slice(1))).toBe(false);
    expect(inviteCodeMatches(code, `${code}x`)).toBe(false);
  });

  it('never matches a missing code', () => {
    expect(inviteCodeMatches(null, 'anything')).toBe(false);
    expect(inviteCodeMatches('code', undefined)).toBe(false);
    expect(inviteCodeMatches('code', '')).toBe(false);
  });
});
