import { redactUrl } from './logger';

describe('redactUrl', () => {
  it('hides link signatures and keeps the rest', () => {
    expect(
      redactUrl('/api/v1/files/abc/signed-content?expires=1&signature=s3cr3t'),
    ).toBe('/api/v1/files/abc/signed-content?expires=1&signature=REDACTED');
    expect(redactUrl('/x?signature=a&page=2')).toBe(
      '/x?signature=REDACTED&page=2',
    );
    expect(redactUrl('/lessons?page=2')).toBe('/lessons?page=2');
  });
});
