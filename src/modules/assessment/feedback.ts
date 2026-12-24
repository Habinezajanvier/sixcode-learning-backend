import {
  AssessmentFailureReason,
  AssessmentStatus,
  FeedbackVisibility,
  GradingStrategy,
  TestCaseResultStatus,
  TestFailureReason,
} from '@/common/constants.common';
import type {
  AssessmentResultEntity,
  FunctionInvocation,
  TestCaseSnapshot,
  TestExecutionSummary,
} from '@/database/models/assessment.models';
import type { ExecutionRunEntity } from '@/database/models/execution.models';

export type FeedbackRun = Pick<
  ExecutionRunEntity,
  'testCaseId' | 'stderr' | 'compileOutput'
>;

export interface FeedbackInput {
  result: AssessmentResultEntity;
  testCases: TestCaseSnapshot[];
  runs: FeedbackRun[];
  visibility: FeedbackVisibility;
}

export interface TestFeedback {
  position: number;
  title: string | null;
  isHidden: boolean;
  status: TestCaseResultStatus;
  failureReason: TestFailureReason | null;
  marksAwarded: number | null;
  maxMarks: number;
  message: string | null;
  input?: string | null;
  invocation?: FunctionInvocation | null;
  expected?: unknown;
  actual?: unknown;
  stderr?: string | null;
  execution?: TestExecutionSummary | null;
}

export interface AssessmentFeedback {
  status: AssessmentStatus;
  visibility: FeedbackVisibility;
  gradingStrategy: GradingStrategy;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  passed: boolean | null;
  failureReason: AssessmentFailureReason | null;
  message: string | null;
  feedback: string | null;
  evaluatedAt: Date | null;
  tests?: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
    errored: number;
  };
  compileOutput?: string | null;
  testCases?: TestFeedback[];
}

const MESSAGES: Partial<Record<AssessmentStatus, string>> = {
  [AssessmentStatus.PENDING]: 'Your submission is being assessed',
  [AssessmentStatus.AWAITING_REVIEW]:
    'Your submission is waiting for a reviewer',
  [AssessmentStatus.ERROR]:
    'Your submission could not be assessed because of a platform problem. This does not count against you.',
};

export function assessmentFeedback({
  result,
  testCases,
  runs,
  visibility,
}: FeedbackInput): AssessmentFeedback {
  const graded = result.status === AssessmentStatus.COMPLETED;
  const feedback: AssessmentFeedback = {
    status: result.status,
    visibility,
    gradingStrategy: result.gradingStrategy,
    score: graded ? result.score : null,
    maxScore: result.maxScore,
    percentage: graded ? result.percentage : null,
    passed: graded ? result.passed : null,
    failureReason: result.failureReason,
    message:
      MESSAGES[result.status] ??
      (result.failureReason === AssessmentFailureReason.COMPILATION_ERROR
        ? 'Your code did not compile'
        : null),
    feedback: result.feedback,
    evaluatedAt: result.completedAt,
  };

  if (visibility === FeedbackVisibility.SCORE_ONLY) return feedback;

  const detailed = visibility === FeedbackVisibility.DETAILED;
  const snapshots = new Map(testCases.map((test) => [test.id, test]));
  const runsByTest = new Map(runs.map((run) => [run.testCaseId, run]));

  return {
    ...feedback,
    tests: {
      total: result.totalTests,
      passed: result.passedTests,
      failed: result.failedTests,
      skipped: result.skippedTests,
      errored: result.erroredTests,
    },
    compileOutput: runs.find((run) => run.compileOutput)?.compileOutput ?? null,
    testCases: [...(result.testCaseResults ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((test) => {
        const snapshot = snapshots.get(test.testCaseId);
        const summary: TestFeedback = {
          position: test.position,
          title: test.isHidden ? null : (snapshot?.title ?? null),
          isHidden: test.isHidden,
          status: test.status,
          failureReason: test.failureReason,
          marksAwarded: graded ? test.marksAwarded : null,
          maxMarks: test.maxMarks,
          message: test.message,
        };
        if (!detailed || test.isHidden) return summary;

        return {
          ...summary,
          input: snapshot?.input ?? null,
          invocation: snapshot?.invocation ?? null,
          expected: snapshot?.invocation
            ? (snapshot.expectedResult ?? null)
            : (snapshot?.expectedOutput ?? null),
          actual: test.actualResult,
          stderr: runsByTest.get(test.testCaseId)?.stderr ?? null,
          execution: test.execution,
        };
      }),
  };
}
