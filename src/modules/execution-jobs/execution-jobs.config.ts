import { ConfigService } from '@nestjs/config';

export const EXECUTION_JOB_SETTINGS = Symbol('EXECUTION_JOB_SETTINGS');

export interface ExecutionJobSettings {
  redispatchAfterMs: number;
  retryBaseDelayMs: number;
  maxLeaseMs: number;
  sweepBatchSize: number;
  outputRetentionMs: number;
  purgeBatchSize: number;
}

function positiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadExecutionJobSettings(
  config: ConfigService,
): ExecutionJobSettings {
  return {
    redispatchAfterMs:
      positiveInt(config.get('EXECUTION_REDISPATCH_AFTER_SECONDS'), 1800) *
      1000,
    retryBaseDelayMs:
      positiveInt(config.get('EXECUTION_RETRY_DELAY_SECONDS'), 15) * 1000,
    maxLeaseMs:
      positiveInt(config.get('EXECUTION_MAX_LEASE_SECONDS'), 7200) * 1000,
    sweepBatchSize: positiveInt(config.get('EXECUTION_SWEEP_BATCH_SIZE'), 50),
    outputRetentionMs:
      positiveInt(config.get('EXECUTION_OUTPUT_RETENTION_DAYS'), 30) *
      86_400_000,
    purgeBatchSize: positiveInt(config.get('EXECUTION_PURGE_BATCH_SIZE'), 500),
  };
}
