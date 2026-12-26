import {
  CompilationStatus,
  ExecutionProvider,
  ExecutionRunStatus,
  ExecutionState,
} from '@/common/constants.common';
import { executionSettings } from '../../../../test/support/execution';
import type { ExecutionRequest } from '../execution-provider';
import { ProviderErrorKind } from '../execution-provider.error';
import { runExecution } from '../run-execution';
import { Judge0Adapter } from './judge0.adapter';
import { Judge0Client } from './judge0.client';
import type {
  Judge0ConfigInfo,
  Judge0Language,
  Judge0Submission,
} from './judge0.types';

const b64 = (text: string) => Buffer.from(text).toString('base64');

const request: ExecutionRequest = {
  correlationId: 'job-1',
  settings: executionSettings(),
  files: [{ path: 'main.py', content: 'print(input())' }],
  stdin: 'hi',
};

class FakeJudge0 {
  languages: Record<number, Judge0Language> = {
    71: { id: 71, name: 'Python (3.8.1)', compile_cmd: null },
    54: { id: 54, name: 'C++ (GCC 9.2.0)', compile_cmd: 'g++ main.cpp' },
    1: { id: 1, name: 'Old', is_archived: true },
  };
  config: Judge0ConfigInfo = {
    max_cpu_time_limit: 15,
    max_wall_time_limit: 20,
    max_memory_limit: 512_000,
    max_max_processes_and_or_threads: 120,
    max_max_file_size: 4096,
    allow_enable_network: true,
  };
  submissions: Record<string, Judge0Submission[]> = {};
  created: unknown[] = [];
  requests: string[] = [];
  createdToken: string | undefined = 'tok-1';
  deleted: string[] = [];
  down = false;

  fetch = (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    this.requests.push(`${init?.method} ${url.pathname}`);

    if (this.down) return Promise.resolve(json(503, {}));

    if (url.pathname === '/config_info') {
      return Promise.resolve(json(200, this.config));
    }

    const language = /^\/languages\/(\d+)$/.exec(url.pathname);
    if (language) {
      const found = this.languages[Number(language[1])];
      return Promise.resolve(json(found ? 200 : 404, found ?? {}));
    }

    if (init?.method === 'DELETE') {
      const token = url.pathname.split('/').pop()!;
      if (!this.submissions[token]) return Promise.resolve(json(404, {}));
      this.deleted.push(token);
      delete this.submissions[token];
      return Promise.resolve(json(200, { token }));
    }

    if (url.pathname === '/submissions' && init?.method === 'POST') {
      this.created.push(JSON.parse(init.body as string));
      return Promise.resolve(json(201, { token: this.createdToken }));
    }

    const token = /^\/submissions\/(.+)$/.exec(url.pathname)?.[1];
    const states = token ? this.submissions[token] : undefined;
    if (!states?.length) return Promise.resolve(json(404, {}));

    return Promise.resolve(
      json(200, states.length > 1 ? states.shift() : states[0]),
    );
  };
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

const status = (id: number, description = 'x') => ({ id, description });

describe('Judge0Adapter', () => {
  let judge0: FakeJudge0;
  let adapter: Judge0Adapter;
  let time: number;

  const build = (authzToken: string | null) =>
    new Judge0Adapter(
      new Judge0Client(
        {
          baseUrl: 'http://judge0',
          authHeader: 'X-Auth-Token',
          authToken: null,
          authzHeader: 'X-Auth-User',
          authzToken,
          requestTimeoutMs: 1000,
          languageCacheMs: 60_000,
        },
        judge0.fetch,
      ),
      60_000,
      () => time,
    );

  beforeEach(() => {
    judge0 = new FakeJudge0();
    time = 0;
    adapter = build('admin');
  });

  describe('discard', () => {
    const handle = { provider: ExecutionProvider.JUDGE0, reference: 'tok-1' };

    it('deletes the Judge0 submission', async () => {
      judge0.submissions['tok-1'] = [{ status: status(3) }];

      await adapter.discard!(handle);

      expect(judge0.deleted).toEqual(['tok-1']);
    });

    it('treats a submission that is already gone as deleted', async () => {
      await expect(adapter.discard!(handle)).resolves.toBeUndefined();
    });

    it('reports an outage instead of treating it as deleted', async () => {
      judge0.submissions['tok-1'] = [{ status: status(3) }];
      judge0.down = true;

      await expect(adapter.discard!(handle)).rejects.toMatchObject({
        kind: ProviderErrorKind.UNAVAILABLE,
        retryable: true,
      });
    });

    it('is not offered without the admin token', () => {
      expect(build(null).discard).toBeUndefined();
    });
  });

  describe('submit', () => {
    it('creates a Judge0 submission and returns its token', async () => {
      await expect(adapter.submit(request)).resolves.toEqual({
        provider: ExecutionProvider.JUDGE0,
        reference: 'tok-1',
      });
      expect(judge0.created).toEqual([
        expect.objectContaining({ language_id: 71, stdin: b64('hi') }),
      ]);
    });

    it('looks languages up once while the cache is fresh', async () => {
      await adapter.submit(request);
      await adapter.submit(request);
      time = 60_001;
      await adapter.submit(request);

      expect(
        judge0.requests.filter((line) => line === 'GET /languages/71'),
      ).toHaveLength(2);
    });

    it.each([
      ['an unknown language', '999'],
      ['an archived language', '1'],
    ])('refuses %s without retrying', async (_case, key) => {
      await expect(
        adapter.submit({
          ...request,
          settings: executionSettings({ providerLanguageKey: key }),
        }),
      ).rejects.toMatchObject({
        kind: ProviderErrorKind.UNSUPPORTED,
        retryable: false,
      });
      expect(judge0.created).toEqual([]);
    });

    it('reports an outage during the language lookup as retryable', async () => {
      judge0.down = true;

      await expect(adapter.submit(request)).rejects.toMatchObject({
        kind: ProviderErrorKind.UNAVAILABLE,
        retryable: true,
      });
    });

    it('refuses limits above the Judge0 maximums without retrying', async () => {
      await expect(
        adapter.submit({
          ...request,
          settings: executionSettings({ timeout: 60_000, memoryLimit: 1024 }),
        }),
      ).rejects.toMatchObject({
        kind: ProviderErrorKind.REJECTED,
        retryable: false,
        message:
          'Judge0 cannot run with these limits: timeout must be at most 20000 ms on this Judge0; memoryLimit must be at most 500 MB on this Judge0',
      });
      expect(judge0.created).toEqual([]);
    });

    it('reads the Judge0 maximums once while the cache is fresh', async () => {
      await adapter.submit(request);
      await adapter.checkLimits(request.settings);
      time = 60_001;
      await adapter.submit(request);

      expect(
        judge0.requests.filter((line) => line === 'GET /config_info'),
      ).toHaveLength(2);
    });

    it('rejects a configuration without limits', async () => {
      judge0.config = {} as Judge0ConfigInfo;

      await expect(adapter.checkLimits(request.settings)).rejects.toMatchObject(
        { kind: ProviderErrorKind.INVALID_RESPONSE },
      );
    });

    it('rejects a creation response without a token', async () => {
      judge0.createdToken = undefined;

      await expect(adapter.submit(request)).rejects.toMatchObject({
        kind: ProviderErrorKind.INVALID_RESPONSE,
      });
    });
  });

  describe('status and result', () => {
    const handle = { provider: ExecutionProvider.JUDGE0, reference: 'tok-1' };

    it('reports a queued submission without a result', async () => {
      judge0.submissions['tok-1'] = [{ status: status(1) }];

      await expect(adapter.status(handle)).resolves.toBe(ExecutionState.QUEUED);
      await expect(adapter.result(handle)).resolves.toBeNull();
    });

    it('decodes a finished run into the platform result', async () => {
      judge0.submissions['tok-1'] = [
        {
          status: status(3, 'Accepted'),
          language_id: 71,
          stdout: b64('hi\n'),
          stderr: null,
          compile_output: null,
          message: null,
          exit_code: 0,
          time: '0.012',
          memory: 3264,
        },
      ];

      await expect(adapter.result(handle)).resolves.toEqual({
        status: ExecutionRunStatus.COMPLETED,
        compilation: CompilationStatus.NOT_REQUIRED,
        stdout: 'hi\n',
        stderr: null,
        compileOutput: null,
        exitCode: 0,
        timeMs: 12,
        memoryKb: 3264,
        providerReference: 'tok-1',
        error: null,
      });
    });

    it('reports compilation for compiled languages', async () => {
      judge0.submissions['tok-1'] = [
        {
          status: status(11),
          language_id: 54,
          stderr: b64('boom'),
          exit_code: 1,
        },
      ];
      await expect(adapter.result(handle)).resolves.toMatchObject({
        status: ExecutionRunStatus.RUNTIME_ERROR,
        compilation: CompilationStatus.SUCCEEDED,
        stderr: 'boom',
      });

      judge0.submissions['tok-1'] = [
        {
          status: status(6),
          language_id: 54,
          compile_output: b64('main.cpp:1: error'),
        },
      ];
      await expect(adapter.result(handle)).resolves.toMatchObject({
        status: ExecutionRunStatus.COMPILATION_ERROR,
        compilation: CompilationStatus.FAILED,
        compileOutput: 'main.cpp:1: error',
      });
    });

    it('treats a Judge0 internal error as a retryable engine failure', async () => {
      judge0.submissions['tok-1'] = [
        { status: status(13, 'Internal Error'), message: b64('box died') },
      ];

      await expect(adapter.result(handle)).rejects.toMatchObject({
        kind: ProviderErrorKind.ENGINE_FAILURE,
        retryable: true,
        details: { reference: 'tok-1', message: 'box died' },
      });
    });

    it('does not retry an exec format error', async () => {
      judge0.submissions['tok-1'] = [{ status: status(14) }];

      await expect(adapter.result(handle)).rejects.toMatchObject({
        kind: ProviderErrorKind.UNSUPPORTED,
        retryable: false,
      });
    });

    it('rejects a submission without a status', async () => {
      judge0.submissions['tok-1'] = [{ token: 'tok-1' }];

      await expect(adapter.status(handle)).rejects.toMatchObject({
        kind: ProviderErrorKind.INVALID_RESPONSE,
      });
    });

    it('reports an expired token as not found', async () => {
      await expect(adapter.status(handle)).rejects.toMatchObject({
        kind: ProviderErrorKind.NOT_FOUND,
        retryable: false,
      });
    });
  });

  it('runs a submission end to end', async () => {
    judge0.submissions['tok-1'] = [
      { status: status(1) },
      { status: status(2) },
      {
        status: status(5, 'Time Limit Exceeded'),
        language_id: 71,
        stdout: b64('partial'),
        time: '2.004',
        memory: 4000,
      },
    ];

    const { result } = await runExecution(adapter, request, {
      deadlineMs: 10_000,
      sleep: () => Promise.resolve(),
    });

    expect(result).toMatchObject({
      status: ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
      stdout: 'partial',
      timeMs: 2004,
      outputTruncated: false,
    });
  });
});
