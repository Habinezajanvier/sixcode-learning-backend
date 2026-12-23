import { ExecutionRunStatus, ExecutionState } from '@/common/constants.common';

export const JUDGE0_STATUS = {
  IN_QUEUE: 1,
  PROCESSING: 2,
  ACCEPTED: 3,
  WRONG_ANSWER: 4,
  TIME_LIMIT_EXCEEDED: 5,
  COMPILATION_ERROR: 6,
  RUNTIME_ERROR_SIGSEGV: 7,
  RUNTIME_ERROR_SIGXFSZ: 8,
  RUNTIME_ERROR_SIGFPE: 9,
  RUNTIME_ERROR_SIGABRT: 10,
  RUNTIME_ERROR_NZEC: 11,
  RUNTIME_ERROR_OTHER: 12,
  INTERNAL_ERROR: 13,
  EXEC_FORMAT_ERROR: 14,
} as const;

const RUN_STATUS: Record<number, ExecutionRunStatus> = {
  [JUDGE0_STATUS.ACCEPTED]: ExecutionRunStatus.COMPLETED,
  [JUDGE0_STATUS.WRONG_ANSWER]: ExecutionRunStatus.COMPLETED,
  [JUDGE0_STATUS.TIME_LIMIT_EXCEEDED]: ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
  [JUDGE0_STATUS.COMPILATION_ERROR]: ExecutionRunStatus.COMPILATION_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGSEGV]: ExecutionRunStatus.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGXFSZ]:
    ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGFPE]: ExecutionRunStatus.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGABRT]: ExecutionRunStatus.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_NZEC]: ExecutionRunStatus.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_OTHER]: ExecutionRunStatus.RUNTIME_ERROR,
};

export function executionState(statusId: number) {
  if (statusId === JUDGE0_STATUS.IN_QUEUE) return ExecutionState.QUEUED;
  if (statusId === JUDGE0_STATUS.PROCESSING) return ExecutionState.RUNNING;

  return ExecutionState.FINISHED;
}

export function runStatus(statusId: number): ExecutionRunStatus | null {
  return RUN_STATUS[statusId] ?? null;
}
