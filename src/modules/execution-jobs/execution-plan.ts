import {
  ExecutionFailureReason,
  SubmissionFailureReason,
  TestType,
} from '@/common/constants.common';
import type { AssessmentSnapshot } from '@/database/models/assessment.models';
import type { PlannedRun } from '../execution/execution-messages';

const MAX_RETRY_DELAY_MS = 10 * 60_000;

export function planRuns(snapshot: AssessmentSnapshot | null): PlannedRun[] {
  const testCases = (snapshot?.testCases ?? [])
    .filter((testCase) => testCase.testType === TestType.OUTPUT)
    .sort((a, b) => a.position - b.position);

  if (!testCases.length) {
    return [
      {
        position: 0,
        testCaseId: null,
        stdin: null,
        timeLimit: null,
        memoryLimit: null,
      },
    ];
  }

  return testCases.map((testCase, position) => ({
    position,
    testCaseId: testCase.id,
    stdin: testCase.input,
    timeLimit: testCase.timeLimit,
    memoryLimit: testCase.memoryLimit,
  }));
}

export function retryDelayMs(attempt: number, baseMs: number) {
  return Math.min(baseMs * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
}

export function submissionFailureReason(reason: ExecutionFailureReason) {
  switch (reason) {
    case ExecutionFailureReason.PROVIDER_ERROR:
      return SubmissionFailureReason.PROVIDER_ERROR;
    case ExecutionFailureReason.INFRASTRUCTURE_TIMEOUT:
      return SubmissionFailureReason.INFRASTRUCTURE_TIMEOUT;
    default:
      return SubmissionFailureReason.WORKER_ERROR;
  }
}
