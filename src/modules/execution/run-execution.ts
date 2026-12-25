import { ExecutionState } from '@/common/constants.common';
import type {
  ExecutionProviderAdapter,
  ExecutionRequest,
} from './execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from './execution-provider.error';
import { finalizeResult } from './execution-result';

export interface RunOptions {
  deadlineMs: number;
  signal?: AbortSignal;
  pollIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class ExecutionCancelledError extends Error {
  constructor(readonly reference: string | null = null) {
    super('The execution was cancelled');
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runExecution(
  adapter: ExecutionProviderAdapter,
  request: ExecutionRequest,
  options: RunOptions,
) {
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? wait;
  const pollInterval = options.pollIntervalMs ?? 500;
  const giveUpAt = now() + options.deadlineMs;

  const handle = await adapter.submit(request);

  for (;;) {
    const state = await adapter.status(handle);

    if (state === ExecutionState.FINISHED) {
      const raw = await adapter.result(handle);

      if (!raw) {
        throw new ExecutionProviderError(
          adapter.name,
          ProviderErrorKind.INVALID_RESPONSE,
          'The provider reported a finished execution without a result',
          { reference: handle.reference },
        );
      }

      return { handle, result: finalizeResult(raw, request.settings) };
    }

    if (options.signal?.aborted) {
      await adapter.cancel?.(handle).catch(() => undefined);

      throw new ExecutionCancelledError(handle.reference);
    }

    if (now() >= giveUpAt) {
      await adapter.cancel?.(handle).catch(() => undefined);

      throw new ExecutionProviderError(
        adapter.name,
        ProviderErrorKind.TIMEOUT,
        'The provider did not finish the execution in time',
        { reference: handle.reference, state },
      );
    }

    await sleep(Math.min(pollInterval, Math.max(giveUpAt - now(), 0)));
  }
}
