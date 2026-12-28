import { ConfigService } from '@nestjs/config';

import { loadExecutionJobSettings } from './execution-jobs.config';

const load = (values: Record<string, unknown>) =>
  loadExecutionJobSettings(new ConfigService(values));

describe('loadExecutionJobSettings', () => {
  it('falls back to the defaults', () => {
    expect(load({})).toEqual({
      redispatchAfterMs: 1_800_000,
      retryBaseDelayMs: 15_000,
      maxLeaseMs: 7_200_000,
      sweepBatchSize: 50,
      outputRetentionMs: 2_592_000_000,
      purgeBatchSize: 500,
    });
  });

  it('reads the settings, converting seconds and days to milliseconds', () => {
    expect(
      load({
        EXECUTION_REDISPATCH_AFTER_SECONDS: '60',
        EXECUTION_RETRY_DELAY_SECONDS: '5',
        EXECUTION_MAX_LEASE_SECONDS: '600',
        EXECUTION_SWEEP_BATCH_SIZE: '10',
        EXECUTION_OUTPUT_RETENTION_DAYS: '7',
        EXECUTION_PURGE_BATCH_SIZE: '100',
      }),
    ).toEqual({
      redispatchAfterMs: 60_000,
      retryBaseDelayMs: 5_000,
      maxLeaseMs: 600_000,
      sweepBatchSize: 10,
      outputRetentionMs: 604_800_000,
      purgeBatchSize: 100,
    });
  });

  it.each(['0', '-5', '1.5', 'soon', ''])(
    'ignores the invalid value %j',
    (value) => {
      expect(load({ EXECUTION_SWEEP_BATCH_SIZE: value }).sweepBatchSize).toBe(
        50,
      );
    },
  );
});
