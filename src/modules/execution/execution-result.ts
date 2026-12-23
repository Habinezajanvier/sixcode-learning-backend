import { ExecutionRunStatus } from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type {
  ExecutionResult,
  ProviderExecutionResult,
} from './execution-provider';

type Limits = Pick<
  ExecutionSettings,
  'timeLimit' | 'memoryLimit' | 'maxOutputSize'
>;

const OUTPUT_FIELDS = ['stdout', 'stderr', 'compileOutput'] as const;
const MEMORY_EXHAUSTED = 0.95;

export function truncateBytes(text: string, maxBytes: number) {
  const bytes = Buffer.from(text);

  if (bytes.length <= maxBytes) return { text, truncated: false };

  return {
    text: bytes
      .subarray(0, maxBytes)
      .toString()
      .replace(/\uFFFD+$/, ''),
    truncated: true,
  };
}

export function finalizeResult(
  raw: ProviderExecutionResult,
  limits: Limits,
): ExecutionResult {
  const result: ExecutionResult = { ...raw, outputTruncated: false };

  for (const field of OUTPUT_FIELDS) {
    const value = raw[field];
    if (value === null) continue;

    const { text, truncated } = truncateBytes(value, limits.maxOutputSize);
    result[field] = text;
    result.outputTruncated ||= truncated;
  }

  if (raw.status === ExecutionRunStatus.COMPLETED) {
    result.status = enforcedStatus(raw, limits, result.outputTruncated);
  }
  if (
    raw.status === ExecutionRunStatus.RUNTIME_ERROR &&
    raw.memoryKb !== null &&
    raw.memoryKb >= limits.memoryLimit * 1024 * MEMORY_EXHAUSTED
  ) {
    result.status = ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED;
  }

  return result;
}

function enforcedStatus(
  raw: ProviderExecutionResult,
  limits: Limits,
  outputTruncated: boolean,
) {
  if (raw.timeMs !== null && raw.timeMs > limits.timeLimit) {
    return ExecutionRunStatus.TIME_LIMIT_EXCEEDED;
  }
  if (raw.memoryKb !== null && raw.memoryKb > limits.memoryLimit * 1024) {
    return ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED;
  }
  if (outputTruncated) return ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED;

  return ExecutionRunStatus.COMPLETED;
}

export type LearnerExecutionResult = Omit<
  ExecutionResult,
  'providerReference' | 'error'
>;

export function learnerExecutionResult(
  result: ExecutionResult,
): LearnerExecutionResult {
  const hidden = result.status === ExecutionRunStatus.INTERNAL_ERROR;

  return {
    status: result.status,
    compilation: result.compilation,
    stdout: hidden ? null : result.stdout,
    stderr: hidden ? null : result.stderr,
    compileOutput: hidden ? null : result.compileOutput,
    exitCode: result.exitCode,
    timeMs: result.timeMs,
    memoryKb: result.memoryKb,
    outputTruncated: result.outputTruncated,
  };
}
