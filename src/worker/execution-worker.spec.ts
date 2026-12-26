import { randomUUID } from 'node:crypto';

import {
  CompilationStatus,
  ExecutionFailureReason,
  ExecutionProvider,
  ExecutionRunStatus,
} from '@/common/constants.common';
import {
  executionSettings,
  FakeExecutionProvider,
  providerResult,
} from '../../test/support/execution';
import { InMemoryMessageBus } from '../../test/support/message-bus';
import {
  InvalidMessageError,
  MESSAGE_VERSION,
  QUEUES,
  type ExecutionJobMessage,
} from '../modules/execution/execution-messages';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '../modules/execution/execution-provider.error';
import { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { ExecutionWorker } from './execution-worker';

const job: ExecutionJobMessage = {
  version: MESSAGE_VERSION,
  jobId: '11111111-1111-4111-8111-111111111111',
  submissionId: '22222222-2222-4222-8222-222222222222',
  correlationId: '33333333-3333-4333-8333-333333333333',
  attempt: 2,
  settings: executionSettings({ timeout: 5000, timeLimit: 1000 }),
  files: [{ path: 'main.py', content: 'print(input())' }],
  runs: [
    {
      position: 0,
      testCaseId: null,
      stdin: 'a',
      timeLimit: null,
      memoryLimit: null,
    },
    {
      position: 1,
      testCaseId: null,
      stdin: 'b',
      timeLimit: 300,
      memoryLimit: 64,
    },
  ],
};

function setup(provider = new FakeExecutionProvider()) {
  const bus = new InMemoryMessageBus();
  const worker = new ExecutionWorker(
    new ExecutionProviderRegistry([provider]),
    bus,
    'worker-1',
    { sleep: () => Promise.resolve() },
  );

  return { bus, worker, provider, results: () => bus.on(QUEUES.RESULTS) };
}

describe('ExecutionWorker', () => {
  it('reports the start with a lease, then every run result', async () => {
    const { worker, provider, results, bus } = setup();

    await worker.handleJob(job);

    expect(results()).toEqual([
      expect.objectContaining({
        type: 'started',
        jobId: job.jobId,
        attempt: 2,
        workerId: 'worker-1',
        leaseMs: 70_000,
      }),
      expect.objectContaining({
        type: 'completed',
        runs: [
          expect.objectContaining({
            position: 0,
            result: expect.objectContaining({ providerReference: 'run-1' }),
          }),
          expect.objectContaining({
            position: 1,
            result: expect.objectContaining({ providerReference: 'run-2' }),
          }),
        ],
      }),
    ]);
    expect(bus.published.map((entry) => entry.options.messageId)).toEqual([
      `${job.jobId}:2:started`,
      `${job.jobId}:2:completed`,
    ]);
    expect(provider.submitted.map((request) => request.stdin)).toEqual([
      'a',
      'b',
    ]);
    expect(provider.submitted[1].settings).toMatchObject({
      timeLimit: 300,
      memoryLimit: 64,
    });
    expect(provider.discarded).toEqual([]);
  });

  it('stops after a compilation error', async () => {
    const { worker, provider, results } = setup(
      new FakeExecutionProvider({
        result: providerResult({
          status: ExecutionRunStatus.COMPILATION_ERROR,
          compilation: CompilationStatus.FAILED,
        }),
      }),
    );

    await worker.handleJob(job);

    expect(provider.submitted).toHaveLength(1);
    expect(results()[1]).toMatchObject({
      type: 'completed',
      runs: [{ position: 0 }],
    });
  });

  it.each([
    [true, 1],
    [false, 2],
  ])(
    'stops after a failed run only when asked to (stopOnFailure %s)',
    async (stopOnFailure, submitted) => {
      const { worker, provider } = setup(
        new FakeExecutionProvider({
          result: providerResult({
            status: ExecutionRunStatus.RUNTIME_ERROR,
          }),
        }),
      );

      await worker.handleJob({ ...job, stopOnFailure });

      expect(provider.submitted).toHaveLength(submitted);
    },
  );

  it('stops starting runs once the time budget is spent', async () => {
    const { worker, provider, results } = setup(
      new FakeExecutionProvider({ result: providerResult({ timeMs: 600 }) }),
    );

    await worker.handleJob({ ...job, timeBudgetMs: 500 });

    expect(provider.submitted).toHaveLength(1);
    expect(results()[1]).toMatchObject({
      type: 'completed',
      runs: [{ position: 0 }],
      timeBudgetExhausted: true,
    });
  });

  it('runs every test within the time budget', async () => {
    const { worker, provider, results } = setup(
      new FakeExecutionProvider({ result: providerResult({ timeMs: 200 }) }),
    );

    await worker.handleJob({ ...job, timeBudgetMs: 500 });

    expect(provider.submitted).toHaveLength(2);
    expect(results()[1]).not.toHaveProperty('timeBudgetExhausted');
  });

  it('reports a retryable provider failure and discards the runs it made', async () => {
    const { worker, provider, results } = setup(
      new FakeExecutionProvider({
        failOnSubmit: (_request, count) =>
          count === 1
            ? new ExecutionProviderError(
                ExecutionProvider.JUDGE0,
                ProviderErrorKind.UNAVAILABLE,
                'Judge0 is unreachable',
              )
            : null,
      }),
    );

    await worker.handleJob(job);

    expect(results()[1]).toMatchObject({
      type: 'failed',
      failure: {
        reason: ExecutionFailureReason.PROVIDER_ERROR,
        retryable: true,
        message: 'Judge0 is unreachable',
        details: { provider: 'judge0', kind: 'unavailable' },
      },
    });
    expect(provider.discarded).toEqual(['run-1']);
  });

  it('reports an invalid program without retrying', async () => {
    const { worker, results } = setup();

    await worker.handleJob({
      ...job,
      files: [{ path: '../main.py', content: '' }],
    });

    expect(results()[1]).toMatchObject({
      type: 'failed',
      failure: { reason: ExecutionFailureReason.INVALID_JOB, retryable: false },
    });
  });

  it('reports an unexpected error as a retryable worker failure', async () => {
    const { worker, results } = setup(
      new FakeExecutionProvider({ failOnSubmit: () => new Error('boom') }),
    );

    await worker.handleJob(job);

    expect(results()[1]).toMatchObject({
      type: 'failed',
      failure: { reason: ExecutionFailureReason.WORKER_ERROR, retryable: true },
    });
  });

  it('fails a malformed job it can still identify', async () => {
    const { worker, provider, results } = setup();

    await worker.handleJob({ ...job, runs: [] });

    expect(provider.submitted).toEqual([]);
    expect(results()).toEqual([
      expect.objectContaining({
        type: 'failed',
        jobId: job.jobId,
        failure: expect.objectContaining({
          reason: ExecutionFailureReason.INVALID_JOB,
          retryable: false,
        }),
      }),
    ]);
  });

  it('rejects a job it cannot identify', async () => {
    const { worker, results } = setup();

    await expect(worker.handleJob({ jobId: 'x' })).rejects.toThrow(
      'Invalid message',
    );
    expect(results()).toEqual([]);
  });

  it('lets a failed report be retried by the broker', async () => {
    const { worker, bus } = setup();
    bus.failPublishing = true;

    await expect(worker.handleJob(job)).rejects.toThrow(
      'RabbitMQ is unavailable',
    );
  });

  describe('cancellation', () => {
    const cancellation = { version: MESSAGE_VERSION, jobId: job.jobId };
    const cancelledJobs = (worker: ExecutionWorker) =>
      worker.metrics.value('execution_worker_jobs_total', {
        outcome: 'cancelled',
        reason: 'none',
      });

    it('stops a running job, cancels its provider run and discards its runs', async () => {
      const provider = new FakeExecutionProvider({ pollsUntilFinished: 2 });
      const bus = new InMemoryMessageBus();
      let sleeps = 0;
      const worker: ExecutionWorker = new ExecutionWorker(
        new ExecutionProviderRegistry([provider]),
        bus,
        'worker-1',
        {
          sleep: async () => {
            if (++sleeps === 3) await worker.handleCancellation(cancellation);
          },
        },
      );

      await worker.handleJob(job);

      expect(provider.submitted).toHaveLength(2);
      expect(provider.cancelled).toEqual(['run-2']);
      expect(provider.discarded).toEqual(['run-1', 'run-2']);
      expect(bus.on(QUEUES.RESULTS)).toEqual([
        expect.objectContaining({ type: 'started' }),
      ]);
      expect(cancelledJobs(worker)).toBe(1);
      expect(worker.metrics.jobsInProgress).toBe(0);
    });

    it('skips a job cancelled before it arrived', async () => {
      const { worker, provider, results } = setup();

      await worker.handleCancellation(cancellation);
      await worker.handleJob(job);

      expect(provider.submitted).toEqual([]);
      expect(results()).toEqual([]);
      expect(cancelledJobs(worker)).toBe(1);
    });

    it('runs other jobs', async () => {
      const { worker, results } = setup();

      await worker.handleCancellation({
        ...cancellation,
        jobId: '44444444-4444-4444-8444-444444444444',
      });
      await worker.handleJob(job);

      expect(results()[1]).toMatchObject({ type: 'completed' });
    });

    it('forgets a cancellation after a day', async () => {
      const { worker, results } = setup();
      const now = jest.spyOn(Date, 'now').mockReturnValue(0);
      try {
        await worker.handleCancellation(cancellation);
        now.mockReturnValue(24 * 60 * 60 * 1000 + 1);
        await worker.handleCancellation({
          ...cancellation,
          jobId: randomUUID(),
        });
      } finally {
        now.mockRestore();
      }

      await worker.handleJob(job);

      expect(results()[1]).toMatchObject({ type: 'completed' });
    });

    it('remembers at most ten thousand cancellations', async () => {
      const { worker, results } = setup();

      await worker.handleCancellation(cancellation);
      for (let count = 0; count < 10_000; count += 1) {
        await worker.handleCancellation({
          ...cancellation,
          jobId: randomUUID(),
        });
      }
      await worker.handleJob(job);

      expect(results()[1]).toMatchObject({ type: 'completed' });
    });

    it('rejects a malformed cancellation', () => {
      const { worker } = setup();

      expect(() => worker.handleCancellation({ jobId: 'x' })).toThrow(
        InvalidMessageError,
      );
    });
  });

  describe('cleanup', () => {
    const cleanup = {
      version: MESSAGE_VERSION,
      provider: ExecutionProvider.JUDGE0,
      references: ['tok-1', 'tok-2'],
    };

    it('discards provider executions', async () => {
      const { worker, provider } = setup();

      await worker.handleCleanup(cleanup);

      expect(provider.discarded).toEqual(['tok-1', 'tok-2']);
    });

    it('does nothing for a provider that keeps no records', async () => {
      const { worker } = setup(
        new FakeExecutionProvider({ discardable: false }),
      );

      await expect(worker.handleCleanup(cleanup)).resolves.toBeUndefined();
    });

    it('does not fail when the provider cannot discard', async () => {
      const { worker } = setup(
        new FakeExecutionProvider({ failDiscard: true }),
      );

      await expect(worker.handleCleanup(cleanup)).resolves.toBeUndefined();
    });
  });

  describe('metrics', () => {
    const jobs = (worker: ExecutionWorker, labels: Record<string, string>) =>
      worker.metrics.value('execution_worker_jobs_total', labels);

    it('counts completed jobs and their runs', async () => {
      const { worker } = setup();

      await worker.handleJob(job);

      expect(jobs(worker, { outcome: 'completed', reason: 'none' })).toBe(1);
      expect(
        worker.metrics.value('execution_worker_runs_total', {
          status: ExecutionRunStatus.COMPLETED,
        }),
      ).toBe(2);
      expect(worker.metrics.jobsInProgress).toBe(0);
    });

    it('counts failed jobs by reason and the executions they discarded', async () => {
      const { worker } = setup(
        new FakeExecutionProvider({
          failOnSubmit: (_request, count) =>
            count === 1
              ? new ExecutionProviderError(
                  ExecutionProvider.JUDGE0,
                  ProviderErrorKind.UNAVAILABLE,
                  'Judge0 is unreachable',
                )
              : null,
        }),
      );

      await worker.handleJob(job);

      expect(
        jobs(worker, {
          outcome: 'failed',
          reason: ExecutionFailureReason.PROVIDER_ERROR,
        }),
      ).toBe(1);
      expect(
        worker.metrics.value('execution_worker_provider_discards_total', {
          result: 'deleted',
        }),
      ).toBe(1);
    });

    it('counts invalid jobs', async () => {
      const { worker } = setup();

      await worker.handleJob({ ...job, runs: [] });
      await worker.handleJob({ jobId: 'x' }).catch(() => undefined);

      expect(
        jobs(worker, {
          outcome: 'failed',
          reason: ExecutionFailureReason.INVALID_JOB,
        }),
      ).toBe(1);
      expect(jobs(worker, { outcome: 'rejected', reason: 'invalid_job' })).toBe(
        1,
      );
    });

    it('releases the in-progress gauge when a report fails', async () => {
      const { worker, bus } = setup();
      bus.failPublishing = true;

      await worker.handleJob(job).catch(() => undefined);

      expect(worker.metrics.jobsInProgress).toBe(0);
    });
  });
});
