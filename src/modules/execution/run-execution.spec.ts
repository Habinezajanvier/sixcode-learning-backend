import { ExecutionRunStatus } from '@/common/constants.common';
import {
  executionSettings,
  FakeExecutionProvider,
  providerResult,
} from '../../../test/support/execution';
import type { ExecutionRequest } from './execution-provider';
import { ProviderErrorKind } from './execution-provider.error';
import { ExecutionCancelledError, runExecution } from './run-execution';

const request: ExecutionRequest = {
  correlationId: 'job-1',
  settings: executionSettings({ maxOutputSize: 4 }),
  files: [{ path: 'main.py', content: 'print(1)' }],
  stdin: null,
};

function clock() {
  let time = 0;
  const sleeps: number[] = [];

  return {
    sleeps,
    now: () => time,
    sleep: (ms: number) => {
      sleeps.push(ms);
      time += ms;
      return Promise.resolve();
    },
  };
}

describe('runExecution', () => {
  it('polls until the provider finishes and normalises the result', async () => {
    const provider = new FakeExecutionProvider({
      pollsUntilFinished: 2,
      result: providerResult({ stdout: 'hello' }),
    });
    const time = clock();

    const { handle, result } = await runExecution(provider, request, {
      deadlineMs: 5000,
      pollIntervalMs: 100,
      ...time,
    });

    expect(provider.submitted).toEqual([request]);
    expect(handle.reference).toBe('run-1');
    expect(time.sleeps).toEqual([100, 100]);
    expect(result).toMatchObject({
      status: ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED,
      stdout: 'hell',
      outputTruncated: true,
    });
  });

  it('cancels the provider run when asked to stop', async () => {
    const provider = new FakeExecutionProvider({ pollsUntilFinished: 100 });
    const controller = new AbortController();

    const run = runExecution(provider, request, {
      deadlineMs: 5000,
      signal: controller.signal,
      sleep: () => {
        controller.abort();
        return Promise.resolve();
      },
    });

    await expect(run).rejects.toThrow(ExecutionCancelledError);
    await expect(run).rejects.toMatchObject({ reference: 'run-1' });
    expect(provider.cancelled).toEqual(['run-1']);
  });

  it('waits between polls on the real clock by default', async () => {
    const provider = new FakeExecutionProvider({ pollsUntilFinished: 2 });

    await expect(
      runExecution(provider, request, { deadlineMs: 5000, pollIntervalMs: 5 }),
    ).resolves.toMatchObject({ handle: { reference: 'run-1' } });
  });

  it('still stops when the provider fails to cancel', async () => {
    const provider = new FakeExecutionProvider({ pollsUntilFinished: 100 });
    provider.cancel = () => Promise.reject(new Error('provider unavailable'));
    const controller = new AbortController();
    controller.abort();

    await expect(
      runExecution(provider, request, {
        deadlineMs: 5000,
        signal: controller.signal,
        ...clock(),
      }),
    ).rejects.toThrow(ExecutionCancelledError);
  });

  it('describes a cancellation without a provider reference', () => {
    expect(new ExecutionCancelledError()).toMatchObject({
      reference: null,
      message: 'The execution was cancelled',
    });
  });

  it('cancels and reports a retryable timeout when the provider is too slow', async () => {
    const provider = new FakeExecutionProvider({ pollsUntilFinished: 100 });

    await expect(
      runExecution(provider, request, {
        deadlineMs: 250,
        pollIntervalMs: 100,
        ...clock(),
      }),
    ).rejects.toMatchObject({
      kind: ProviderErrorKind.TIMEOUT,
      retryable: true,
    });
    expect(provider.cancelled).toEqual(['run-1']);
  });

  it('times out without cancelling when the provider cannot cancel', async () => {
    const provider = new FakeExecutionProvider({
      pollsUntilFinished: 100,
      cancellable: false,
    });

    await expect(
      runExecution(provider, request, { deadlineMs: 0, ...clock() }),
    ).rejects.toMatchObject({ kind: ProviderErrorKind.TIMEOUT });
    expect(provider.cancelled).toEqual([]);
  });

  it('rejects a finished execution that has no result', async () => {
    const provider = new FakeExecutionProvider({ result: null });

    await expect(
      runExecution(provider, request, { deadlineMs: 1000, ...clock() }),
    ).rejects.toMatchObject({
      kind: ProviderErrorKind.INVALID_RESPONSE,
      retryable: false,
    });
  });
});
