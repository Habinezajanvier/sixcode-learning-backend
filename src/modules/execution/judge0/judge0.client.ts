import { ExecutionProvider } from '@/common/constants.common';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '../execution-provider.error';
import type { Judge0Settings } from './judge0.config';

export type Fetch = typeof fetch;

const { JUDGE0 } = ExecutionProvider;

export class Judge0Client {
  constructor(
    private readonly settings: Judge0Settings,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  get<T>(path: string) {
    return this.request<T>(path, { method: 'GET' });
  }

  delete<T>(path: string) {
    if (!this.settings.authzToken) {
      return Promise.reject(
        new ExecutionProviderError(
          JUDGE0,
          ProviderErrorKind.UNSUPPORTED,
          'Deleting Judge0 submissions needs JUDGE0_AUTHZ_TOKEN',
        ),
      );
    }

    return this.request<T>(path, {
      method: 'DELETE',
      headers: { [this.settings.authzHeader]: this.settings.authzToken },
    });
  }

  get canDelete() {
    return Boolean(this.settings.authzToken);
  }

  post<T>(path: string, body: unknown) {
    return this.request<T>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const headers = new Headers(init.headers);
    if (this.settings.authToken) {
      headers.set(this.settings.authHeader, this.settings.authToken);
    }

    let response: Response;
    try {
      response = await this.fetchFn(`${this.settings.baseUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.settings.requestTimeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError';

      throw new ExecutionProviderError(
        JUDGE0,
        timedOut ? ProviderErrorKind.TIMEOUT : ProviderErrorKind.UNAVAILABLE,
        timedOut ? 'Judge0 did not respond in time' : 'Judge0 is unreachable',
        { path: pathOnly(path) },
      );
    }

    const text = await response.text().catch(() => '');

    if (!response.ok) throw failure(response.status, path, text);

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ExecutionProviderError(
        JUDGE0,
        ProviderErrorKind.INVALID_RESPONSE,
        'Judge0 returned a response that is not JSON',
        { path: pathOnly(path), status: response.status },
      );
    }
  }
}

function failure(status: number, path: string, text: string) {
  const details = { path: pathOnly(path), status, body: parseBody(text) };

  if (status === 429) {
    return new ExecutionProviderError(
      JUDGE0,
      ProviderErrorKind.RATE_LIMITED,
      'Judge0 is rate limiting requests',
      details,
    );
  }
  if (status >= 500) {
    return new ExecutionProviderError(
      JUDGE0,
      ProviderErrorKind.UNAVAILABLE,
      `Judge0 failed with status ${status}`,
      details,
    );
  }
  if (status === 404) {
    return new ExecutionProviderError(
      JUDGE0,
      ProviderErrorKind.NOT_FOUND,
      'Judge0 does not know this resource',
      details,
    );
  }

  return new ExecutionProviderError(
    JUDGE0,
    ProviderErrorKind.REJECTED,
    status === 401 || status === 403
      ? 'Judge0 refused the credentials'
      : `Judge0 rejected the request with status ${status}`,
    details,
  );
}

function parseBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text.slice(0, 500);
  }
}

function pathOnly(path: string) {
  return path.split('?')[0];
}
