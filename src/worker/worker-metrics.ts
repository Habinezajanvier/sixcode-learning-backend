import type { ExecutionRunStatus } from '@/common/constants.common';
import type { ExecutionFailure } from '../modules/execution/execution-messages';
import { MetricsRegistry } from './metrics';

const JOBS = 'execution_worker_jobs_total';
const IN_PROGRESS = 'execution_worker_jobs_in_progress';
const DURATION = 'execution_worker_job_duration_seconds';
const RUNS = 'execution_worker_runs_total';
const DISCARDS = 'execution_worker_provider_discards_total';
const BROKER = 'execution_worker_rabbitmq_connected';
const STARTED = 'process_start_time_seconds';

export class WorkerMetrics {
  private readonly registry = new MetricsRegistry();
  private inProgress = 0;

  constructor(now = Date.now()) {
    this.registry.define(
      JOBS,
      'counter',
      'Execution jobs finished by this worker, by outcome and failure reason.',
    );
    this.registry.define(
      IN_PROGRESS,
      'gauge',
      'Execution jobs this worker is running now.',
    );
    this.registry.define(
      DURATION,
      'summary',
      'Time spent running execution jobs, by outcome.',
    );
    this.registry.define(
      RUNS,
      'counter',
      'Provider runs finished by this worker, by run status.',
    );
    this.registry.define(
      DISCARDS,
      'counter',
      'Provider executions this worker deleted after use, by result.',
    );
    this.registry.define(
      BROKER,
      'gauge',
      'Whether this worker is connected to RabbitMQ (1) or not (0).',
    );
    this.registry.define(STARTED, 'gauge', 'When this worker started.');
    this.registry.set(STARTED, {}, Math.floor(now / 1000));
    this.registry.set(IN_PROGRESS, {}, 0);
  }

  get jobsInProgress() {
    return this.inProgress;
  }

  jobStarted() {
    this.registry.set(IN_PROGRESS, {}, ++this.inProgress);
  }

  jobFinished() {
    this.registry.set(IN_PROGRESS, {}, --this.inProgress);
  }

  jobCompleted(durationMs: number) {
    this.registry.inc(JOBS, { outcome: 'completed', reason: 'none' });
    this.registry.observe(
      DURATION,
      { outcome: 'completed' },
      durationMs / 1000,
    );
  }

  jobFailed(failure: ExecutionFailure, durationMs?: number) {
    this.registry.inc(JOBS, { outcome: 'failed', reason: failure.reason });
    if (durationMs !== undefined) {
      this.registry.observe(DURATION, { outcome: 'failed' }, durationMs / 1000);
    }
  }

  jobCancelled(durationMs?: number) {
    this.registry.inc(JOBS, { outcome: 'cancelled', reason: 'none' });
    if (durationMs !== undefined) {
      this.registry.observe(
        DURATION,
        { outcome: 'cancelled' },
        durationMs / 1000,
      );
    }
  }

  jobRejected() {
    this.registry.inc(JOBS, { outcome: 'rejected', reason: 'invalid_job' });
  }

  runFinished(status: ExecutionRunStatus) {
    this.registry.inc(RUNS, { status });
  }

  discarded(deleted: boolean) {
    this.registry.inc(DISCARDS, { result: deleted ? 'deleted' : 'failed' });
  }

  value(name: string, labels: Record<string, string> = {}) {
    return this.registry.value(name, labels);
  }

  render(brokerConnected: boolean) {
    this.registry.set(BROKER, {}, brokerConnected ? 1 : 0);

    return this.registry.render();
  }
}
