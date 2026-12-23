import { ProviderErrorKind } from '../execution-provider.error';
import { type Fetch, Judge0Client } from './judge0.client';

const settings = {
  baseUrl: 'http://judge0.internal',
  authHeader: 'X-Auth-Token',
  authToken: 'secret',
  authzHeader: 'X-Auth-User',
  authzToken: 'admin-secret',
  requestTimeoutMs: 1000,
  languageCacheMs: 1000,
};

function respond(status: number, body: unknown) {
  return jest.fn<ReturnType<Fetch>, Parameters<Fetch>>(() =>
    Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        status,
      }),
    ),
  );
}

describe('Judge0Client', () => {
  it('sends the auth token and parses JSON', async () => {
    const fetchFn = respond(201, { token: 'abc' });
    const client = new Judge0Client(settings, fetchFn);

    await expect(client.post('/submissions', { a: 1 })).resolves.toEqual({
      token: 'abc',
    });

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('http://judge0.internal/submissions');
    expect(new Headers(init?.headers).get('X-Auth-Token')).toBe('secret');
    expect(init?.body).toBe('{"a":1}');
  });

  it.each([
    [429, ProviderErrorKind.RATE_LIMITED, true],
    [500, ProviderErrorKind.UNAVAILABLE, true],
    [503, ProviderErrorKind.UNAVAILABLE, true],
    [404, ProviderErrorKind.NOT_FOUND, false],
    [401, ProviderErrorKind.REJECTED, false],
    [422, ProviderErrorKind.REJECTED, false],
  ])('maps HTTP %i to %s', async (status, kind, retryable) => {
    const client = new Judge0Client(settings, respond(status, { error: 'x' }));

    await expect(
      client.get('/submissions/abc?fields=status'),
    ).rejects.toMatchObject({
      kind,
      retryable,
      details: {
        path: '/submissions/abc',
        status,
        body: { error: 'x' },
      },
    });
  });

  it('never puts the auth token in error details', async () => {
    const client = new Judge0Client(settings, respond(401, 'denied'));

    await client.get('/about').catch((error: { details: unknown }) => {
      expect(JSON.stringify(error.details)).not.toContain('secret');
    });
  });

  it('deletes with the admin token', async () => {
    const fetchFn = respond(200, { token: 'abc' });
    await new Judge0Client(settings, fetchFn).delete('/submissions/abc');

    const [, init] = fetchFn.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(init?.method).toBe('DELETE');
    expect(headers.get('X-Auth-User')).toBe('admin-secret');
    expect(headers.get('X-Auth-Token')).toBe('secret');
  });

  it('cannot delete without the admin token', async () => {
    const fetchFn = respond(200, {});
    const client = new Judge0Client({ ...settings, authzToken: null }, fetchFn);

    expect(client.canDelete).toBe(false);
    await expect(client.delete('/submissions/abc')).rejects.toMatchObject({
      kind: ProviderErrorKind.UNSUPPORTED,
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('reports an unreachable Judge0 as retryable', async () => {
    const client = new Judge0Client(settings, () =>
      Promise.reject(new TypeError('fetch failed')),
    );

    await expect(client.get('/about')).rejects.toMatchObject({
      kind: ProviderErrorKind.UNAVAILABLE,
      retryable: true,
    });
  });

  it('reports a slow Judge0 as a timeout', async () => {
    const timeout = Object.assign(new Error('timed out'), {
      name: 'TimeoutError',
    });
    const client = new Judge0Client(settings, () => Promise.reject(timeout));

    await expect(client.get('/about')).rejects.toMatchObject({
      kind: ProviderErrorKind.TIMEOUT,
      retryable: true,
    });
  });

  it('rejects a response that is not JSON', async () => {
    const client = new Judge0Client(settings, respond(200, '<html>'));

    await expect(client.get('/about')).rejects.toMatchObject({
      kind: ProviderErrorKind.INVALID_RESPONSE,
    });
  });
});
