import { ExecutionRunStatus } from '@/common/constants.common';
import {
  executionSettings,
  providerResult,
} from '../../../test/support/execution';
import {
  finalizeResult,
  learnerExecutionResult,
  truncateBytes,
} from './execution-result';

const limits = executionSettings({
  timeLimit: 1000,
  memoryLimit: 64,
  maxOutputSize: 8,
});

describe('truncateBytes', () => {
  it('keeps text within the limit', () => {
    expect(truncateBytes('hello', 5)).toEqual({
      text: 'hello',
      truncated: false,
    });
  });

  it('cuts on a character boundary', () => {
    expect(truncateBytes('aéé', 4)).toEqual({ text: 'aé', truncated: true });
  });
});

describe('finalizeResult', () => {
  it('passes a result within the limits through', () => {
    expect(finalizeResult(providerResult({ stdout: 'ok' }), limits)).toEqual({
      ...providerResult({ stdout: 'ok' }),
      outputTruncated: false,
    });
  });

  it('truncates every output stream to the output limit', () => {
    const result = finalizeResult(
      providerResult({
        status: ExecutionRunStatus.RUNTIME_ERROR,
        stdout: '0123456789',
        stderr: 'Traceback (most recent call last)',
      }),
      limits,
    );

    expect(result).toMatchObject({
      status: ExecutionRunStatus.RUNTIME_ERROR,
      stdout: '01234567',
      stderr: 'Tracebac',
      outputTruncated: true,
    });
  });

  it('marks oversized output from a completed run as exceeding the limit', () => {
    expect(
      finalizeResult(providerResult({ stdout: '0123456789' }), limits).status,
    ).toBe(ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED);
  });

  it('enforces the time limit when the provider did not', () => {
    expect(
      finalizeResult(providerResult({ timeMs: 1001 }), limits).status,
    ).toBe(ExecutionRunStatus.TIME_LIMIT_EXCEEDED);
  });

  it('enforces the memory limit when the provider did not', () => {
    expect(
      finalizeResult(providerResult({ memoryKb: 64 * 1024 + 1 }), limits)
        .status,
    ).toBe(ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED);
  });

  it('reports a crash at the memory limit as exceeding it', () => {
    const crashed = (memoryKb: number) =>
      finalizeResult(
        providerResult({ status: ExecutionRunStatus.RUNTIME_ERROR, memoryKb }),
        limits,
      ).status;

    expect(crashed(64 * 1024 * 0.95)).toBe(
      ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED,
    );
    expect(crashed(1024)).toBe(ExecutionRunStatus.RUNTIME_ERROR);
  });

  it('keeps the provider verdict for failed runs', () => {
    expect(
      finalizeResult(
        providerResult({
          status: ExecutionRunStatus.COMPILATION_ERROR,
          timeMs: 5000,
        }),
        limits,
      ).status,
    ).toBe(ExecutionRunStatus.COMPILATION_ERROR);
  });
});

describe('learnerExecutionResult', () => {
  it('hides the provider reference and internal error details', () => {
    const visible = learnerExecutionResult(
      finalizeResult(
        providerResult({
          status: ExecutionRunStatus.RUNTIME_ERROR,
          stderr: 'ZeroDivisionError',
          error: { code: 'x', message: 'host judge0-7 failed' },
        }),
        limits,
      ),
    );

    expect(visible).not.toHaveProperty('providerReference');
    expect(visible).not.toHaveProperty('error');
    expect(visible.stderr).toBe('ZeroDivi');
  });

  it('shows no output from an internal error', () => {
    const visible = learnerExecutionResult(
      finalizeResult(
        providerResult({
          status: ExecutionRunStatus.INTERNAL_ERROR,
          stdout: null,
          stderr: '/box/run: sandbox failure',
        }),
        limits,
      ),
    );

    expect(visible).toMatchObject({
      status: ExecutionRunStatus.INTERNAL_ERROR,
      stdout: null,
      stderr: null,
      compileOutput: null,
    });
  });
});
