import {
  ExecutionFailureReason,
  ExecutionProvider,
} from '@/common/constants.common';
import { executionSettings } from '../../../test/support/execution';
import {
  InvalidMessageError,
  jobBudgetMs,
  MESSAGE_VERSION,
  parseCancellationMessage,
  parseCleanupMessage,
  parseJobMessage,
  parseResultMessage,
} from './execution-messages';

const ids = {
  jobId: '11111111-1111-4111-8111-111111111111',
  submissionId: '22222222-2222-4222-8222-222222222222',
  correlationId: '33333333-3333-4333-8333-333333333333',
};

const job = {
  version: MESSAGE_VERSION,
  ...ids,
  attempt: 1,
  settings: executionSettings(),
  files: [{ path: 'main.py', content: 'print(1)' }],
  runs: [
    {
      position: 0,
      testCaseId: null,
      stdin: null,
      timeLimit: null,
      memoryLimit: null,
    },
  ],
};

const result = {
  version: MESSAGE_VERSION,
  jobId: ids.jobId,
  correlationId: ids.correlationId,
  attempt: 1,
  workerId: 'worker-1',
};

describe('parseJobMessage', () => {
  it('accepts a valid job', () => {
    expect(parseJobMessage(job)).toBe(job);
  });

  it('accepts a job with a time budget', () => {
    expect(parseJobMessage({ ...job, timeBudgetMs: 60_000 })).toMatchObject({
      timeBudgetMs: 60_000,
    });
  });

  it('accepts a job that stops on the first failed run', () => {
    expect(parseJobMessage({ ...job, stopOnFailure: true })).toMatchObject({
      stopOnFailure: true,
    });
  });

  it.each([
    ['an unknown version', { version: 2 }, 'unsupported version'],
    ['a job id that is not a UUID', { jobId: 'x' }, 'jobId must be a UUID'],
    ['attempt 0', { attempt: 0 }, 'attempt must be a positive integer'],
    [
      'an unknown provider',
      { settings: { ...job.settings, provider: 'docker' } },
      'settings.provider is unknown',
    ],
    [
      'a zero timeout',
      { settings: { ...job.settings, timeout: 0 } },
      'settings.timeout must be a positive integer',
    ],
    [
      'malformed files',
      { files: [{ path: 'main.py' }] },
      'files must be a list of { path, content }',
    ],
    ['no runs', { runs: [] }, 'runs must be a non-empty list'],
    [
      'a malformed run',
      { runs: [{ position: 0, testCaseId: 'x', stdin: null }] },
      'runs[0] is malformed',
    ],
    [
      'a stopOnFailure that is not a boolean',
      { stopOnFailure: 'yes' },
      'stopOnFailure must be a boolean',
    ],
    [
      'a zero time budget',
      { timeBudgetMs: 0 },
      'timeBudgetMs must be a positive integer',
    ],
  ])('rejects %s', (_case, change, problem) => {
    expect(() => parseJobMessage({ ...job, ...change })).toThrow(
      expect.objectContaining({ problems: [problem] }),
    );
  });

  it('rejects something that is not an object', () => {
    expect(() => parseJobMessage('job')).toThrow(InvalidMessageError);
  });
});

describe('parseResultMessage', () => {
  it.each([
    { type: 'started', startedAt: '2026-01-01T00:00:00Z', leaseMs: 1000 },
    { type: 'completed', finishedAt: '2026-01-01T00:00:00Z', runs: [] },
    {
      type: 'completed',
      finishedAt: '2026-01-01T00:00:00Z',
      runs: [],
      timeBudgetExhausted: true,
    },
    {
      type: 'failed',
      finishedAt: '2026-01-01T00:00:00Z',
      failure: {
        reason: ExecutionFailureReason.PROVIDER_ERROR,
        retryable: true,
        message: 'down',
        details: {},
      },
    },
  ])('accepts a $type result', (event) => {
    expect(parseResultMessage({ ...result, ...event })).toMatchObject(event);
  });

  it.each([
    [
      { type: 'started', startedAt: 'now' },
      'leaseMs must be a positive integer',
    ],
    [
      { type: 'completed', runs: [{ position: 0 }] },
      'runs must be a list of results',
    ],
    [{ type: 'failed', failure: { reason: 'oops' } }, 'failure is malformed'],
    [
      { type: 'completed', runs: [], timeBudgetExhausted: 'yes' },
      'timeBudgetExhausted must be a boolean',
    ],
    [{ type: 'paused' }, 'type is unknown'],
  ])('rejects %j', (event, problem) => {
    expect(() => parseResultMessage({ ...result, ...event })).toThrow(
      expect.objectContaining({ problems: [problem] }),
    );
  });
});

describe('parseCancellationMessage', () => {
  it('accepts a job id', () => {
    const message = { version: MESSAGE_VERSION, jobId: ids.jobId };

    expect(parseCancellationMessage(message)).toBe(message);
  });

  it('rejects a job id that is not a UUID', () => {
    expect(() =>
      parseCancellationMessage({ version: MESSAGE_VERSION, jobId: 'x' }),
    ).toThrow(InvalidMessageError);
  });
});

describe('parseCleanupMessage', () => {
  it('accepts provider references', () => {
    const message = {
      version: MESSAGE_VERSION,
      provider: ExecutionProvider.JUDGE0,
      references: ['tok-1'],
    };

    expect(parseCleanupMessage(message)).toBe(message);
  });

  it('rejects empty references', () => {
    expect(() =>
      parseCleanupMessage({
        version: MESSAGE_VERSION,
        provider: ExecutionProvider.JUDGE0,
        references: [''],
      }),
    ).toThrow(InvalidMessageError);
  });
});

describe('jobBudgetMs', () => {
  it('allows each run its timeout plus polling time', () => {
    expect(jobBudgetMs({ timeout: 10_000 }, 3)).toBe(120_000);
    expect(jobBudgetMs({ timeout: 10_000 }, 0)).toBe(40_000);
  });
});
