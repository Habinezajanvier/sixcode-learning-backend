import { hostname } from 'os';

import {
  ExecutionFailureReason,
  ExecutionRunStatus,
} from '@/common/constants.common';
import { logger } from '@/utils/logger';
import {
  type CompletedRun,
  type ExecutionFailure,
  type ExecutionJobMessage,
  type ExecutionResultMessage,
  InvalidMessageError,
  jobBudgetMs,
  MESSAGE_VERSION,
  parseCancellationMessage,
  parseCleanupMessage,
  parseJobMessage,
  QUEUES,
  runBudgetMs,
} from '../modules/execution/execution-messages';
import type { ExecutionProviderAdapter } from '../modules/execution/execution-provider';
import {
  ExecutionProviderError,
  InvalidExecutionRequestError,
} from '../modules/execution/execution-provider.error';
import type { ExecutionProviderRegistry } from '../modules/execution/execution-provider.registry';
import { buildExecutionRequest } from '../modules/execution/execution-request';
import {
  ExecutionCancelledError,
  runExecution,
  type RunOptions,
} from '../modules/execution/run-execution';
import type { MessageBus } from '../modules/messaging/message-bus';
import { WorkerMetrics } from './worker-metrics';

const FAILED_RUNS = new Set([
  ExecutionRunStatus.RUNTIME_ERROR,
  ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
  ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED,
  ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED,
]);

const REMEMBER_CANCELLED_MS = 24 * 60 * 60 * 1000;
const MAX_REMEMBERED_CANCELLATIONS = 10_000;

type Report =
  | { type: 'completed'; runs: CompletedRun[]; timeBudgetExhausted?: boolean }
  | { type: 'failed'; failure: ExecutionFailure };

type Outcome = Report | { type: 'cancelled' };

export class ExecutionWorker {
  private readonly cancelled = new Map<string, number>();
  private readonly active = new Map<string, AbortController>();

  constructor(
    private readonly registry: ExecutionProviderRegistry,
    private readonly bus: MessageBus,
    readonly workerId = `${hostname()}:${process.pid}`,
    private readonly runOptions: Partial<RunOptions> = {},
    readonly metrics = new WorkerMetrics(),
  ) {}

  async handleJob(body: unknown) {
    const job = await this.parse(body);
    if (!job) return;

    if (this.isCancelled(job.jobId)) {
      this.metrics.jobCancelled();
      return;
    }

    this.metrics.jobStarted();
    try {
      await this.run(job);
    } finally {
      this.metrics.jobFinished();
    }
  }

  handleCancellation(body: unknown) {
    const { jobId } = parseCancellationMessage(body);
    const now = Date.now();

    for (const [remembered, forgetAt] of this.cancelled) {
      if (
        forgetAt > now &&
        this.cancelled.size < MAX_REMEMBERED_CANCELLATIONS
      ) {
        break;
      }
      this.cancelled.delete(remembered);
    }
    this.cancelled.set(jobId, now + REMEMBER_CANCELLED_MS);
    this.active.get(jobId)?.abort();

    return Promise.resolve();
  }

  private isCancelled(jobId: string) {
    return (this.cancelled.get(jobId) ?? 0) > Date.now();
  }

  private async run(job: ExecutionJobMessage) {
    const startedAt = Date.now();
    const controller = new AbortController();
    this.active.set(job.jobId, controller);

    try {
      await this.report(job, {
        type: 'started',
        startedAt: new Date(startedAt).toISOString(),
        leaseMs: jobBudgetMs(job.settings, job.runs.length),
      });

      await this.finish(
        job,
        await this.execute(job, controller.signal),
        startedAt,
      );
    } finally {
      this.active.delete(job.jobId);
    }
  }

  private async finish(
    job: ExecutionJobMessage,
    outcome: Outcome,
    startedAt: number,
  ) {
    const durationMs = Date.now() - startedAt;

    if (outcome.type === 'cancelled') {
      this.metrics.jobCancelled(durationMs);
      return;
    }

    await this.report(job, {
      ...outcome,
      finishedAt: new Date().toISOString(),
    });

    if (outcome.type === 'completed') {
      this.metrics.jobCompleted(durationMs);
    } else {
      this.metrics.jobFailed(outcome.failure, durationMs);
    }
  }

  async handleCleanup(body: unknown) {
    const { provider, references } = parseCleanupMessage(body);

    if (!this.registry.supports(provider)) return;
    const adapter = this.registry.get(provider);
    if (!adapter.discard) return;

    await this.discard(adapter, references);
  }

  private async execute(
    job: ExecutionJobMessage,
    signal: AbortSignal,
  ): Promise<Outcome> {
    const runs: CompletedRun[] = [];
    let adapter: ExecutionProviderAdapter | null = null;
    let spentMs = 0;
    const stopIfCancelled = () => {
      if (signal.aborted) throw new ExecutionCancelledError();
    };

    try {
      adapter = this.registry.get(job.settings.provider);

      for (const run of job.runs) {
        stopIfCancelled();
        if (job.timeBudgetMs && spentMs >= job.timeBudgetMs) {
          return { type: 'completed', runs, timeBudgetExhausted: true };
        }

        const settings = {
          ...job.settings,
          timeLimit: run.timeLimit ?? job.settings.timeLimit,
          memoryLimit: run.memoryLimit ?? job.settings.memoryLimit,
        };
        const request = buildExecutionRequest(
          job.correlationId,
          settings,
          job.files,
          run.stdin,
        );
        const { result } = await runExecution(adapter, request, {
          deadlineMs: runBudgetMs(settings),
          signal,
          ...this.runOptions,
        });

        runs.push({
          position: run.position,
          testCaseId: run.testCaseId,
          result,
        });
        this.metrics.runFinished(result.status);
        spentMs += result.timeMs ?? 0;

        if (
          result.status === ExecutionRunStatus.COMPILATION_ERROR ||
          (job.stopOnFailure && FAILED_RUNS.has(result.status))
        ) {
          break;
        }
      }

      stopIfCancelled();
      return { type: 'completed', runs };
    } catch (error) {
      const cancelled = error instanceof ExecutionCancelledError;

      if (adapter?.discard) {
        await this.discard(adapter, [
          ...runs.flatMap((run) => run.result.providerReference ?? []),
          ...(cancelled && error.reference ? [error.reference] : []),
        ]);
      }

      return cancelled
        ? { type: 'cancelled' }
        : { type: 'failed', failure: describeFailure(error) };
    }
  }

  private async discard(
    adapter: ExecutionProviderAdapter,
    references: string[],
  ) {
    for (const reference of references) {
      try {
        await adapter.discard!({ provider: adapter.name, reference });
        this.metrics.discarded(true);
      } catch (error) {
        this.metrics.discarded(false);
        logger.warn('Could not discard a provider execution', {
          provider: adapter.name,
          reference,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private async parse(body: unknown) {
    try {
      return parseJobMessage(body);
    } catch (error) {
      if (!(error instanceof InvalidMessageError)) throw error;

      logger.warn('Rejected an invalid execution job', {
        problems: error.problems,
      });

      const job = identity(body);
      if (!job) {
        this.metrics.jobRejected();
        throw error;
      }

      const failure: ExecutionFailure = {
        reason: ExecutionFailureReason.INVALID_JOB,
        retryable: false,
        message: error.message,
        details: { problems: error.problems },
      };
      await this.report(job, {
        type: 'failed',
        finishedAt: new Date().toISOString(),
        failure,
      });
      this.metrics.jobFailed(failure);
      return null;
    }
  }

  private report(
    job: Pick<ExecutionJobMessage, 'jobId' | 'attempt' | 'correlationId'>,
    event:
      | { type: 'started'; startedAt: string; leaseMs: number }
      | (Report & { finishedAt: string }),
  ) {
    const message = {
      version: MESSAGE_VERSION,
      jobId: job.jobId,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: this.workerId,
      ...event,
    } as ExecutionResultMessage;

    return this.bus.publish(QUEUES.RESULTS, message, {
      messageId: `${job.jobId}:${job.attempt}:${event.type}`,
      correlationId: job.correlationId,
    });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function identity(body: unknown) {
  if (typeof body !== 'object' || body === null) return null;

  const { jobId, attempt, correlationId } = body as Record<string, unknown>;
  const valid =
    typeof jobId === 'string' &&
    UUID.test(jobId) &&
    typeof correlationId === 'string' &&
    UUID.test(correlationId) &&
    Number.isInteger(attempt) &&
    (attempt as number) > 0;

  return valid ? { jobId, attempt: attempt as number, correlationId } : null;
}

export function describeFailure(error: unknown): ExecutionFailure {
  if (error instanceof ExecutionProviderError) {
    return {
      reason: error.failureReason,
      retryable: error.retryable,
      message: error.message,
      details: { provider: error.provider, kind: error.kind, ...error.details },
    };
  }
  if (error instanceof InvalidExecutionRequestError) {
    return {
      reason: ExecutionFailureReason.INVALID_JOB,
      retryable: false,
      message: error.message,
      details: { problems: error.problems },
    };
  }

  return {
    reason: ExecutionFailureReason.WORKER_ERROR,
    retryable: true,
    message: error instanceof Error ? error.message : String(error),
    details: {},
  };
}
