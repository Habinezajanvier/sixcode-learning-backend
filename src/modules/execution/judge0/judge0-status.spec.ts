import { ExecutionRunStatus, ExecutionState } from '@/common/constants.common';
import { executionState, runStatus } from './judge0-status';

describe('Judge0 statuses', () => {
  it.each([
    [1, ExecutionState.QUEUED],
    [2, ExecutionState.RUNNING],
    [3, ExecutionState.FINISHED],
    [13, ExecutionState.FINISHED],
  ])('treats status %i as %s', (id, state) => {
    expect(executionState(id)).toBe(state);
  });

  it.each([
    [3, ExecutionRunStatus.COMPLETED],
    [4, ExecutionRunStatus.COMPLETED],
    [5, ExecutionRunStatus.TIME_LIMIT_EXCEEDED],
    [6, ExecutionRunStatus.COMPILATION_ERROR],
    [7, ExecutionRunStatus.RUNTIME_ERROR],
    [8, ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED],
    [9, ExecutionRunStatus.RUNTIME_ERROR],
    [10, ExecutionRunStatus.RUNTIME_ERROR],
    [11, ExecutionRunStatus.RUNTIME_ERROR],
    [12, ExecutionRunStatus.RUNTIME_ERROR],
  ])('maps status %i to %s', (id, status) => {
    expect(runStatus(id)).toBe(status);
  });

  it.each([1, 2, 13, 14, 99])('has no run verdict for status %i', (id) => {
    expect(runStatus(id)).toBeNull();
  });
});
