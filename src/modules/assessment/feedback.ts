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

export interface ReviewedGrade {
  score: number;
  percentage: number;
  passed: boolean;
  comments: string | null;
  reviewedAt: Date | null;
  automatic: boolean;
}

export interface FeedbackInput {
  result: AssessmentResultEntity;
  testCases: TestCaseSnapshot[];
  runs: FeedbackRun[];
  visibility: FeedbackVisibility;
  review?: ReviewedGrade | null;
  reviewer?: boolean;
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

const FAILURE_MESSAGES: Record<string, string> = {
  [AssessmentFailureReason.COMPILATION_ERROR]: 'Your code did not compile',
  [AssessmentFailureReason.ASSESSMENT_TIMEOUT]:
    'Your program ran out of time before every test could run',
};

export function assessmentFeedback({
  result,
  testCases,
  runs,
  visibility,
  review = null,
  reviewer = false,
}: FeedbackInput): AssessmentFeedback {
  const graded = result.status === AssessmentStatus.COMPLETED && !review;
  const showMarks = graded || reviewer || Boolean(review?.automatic);
  const shown = reviewer ? FeedbackVisibility.DETAILED : visibility;
  const feedback: AssessmentFeedback = {
    status: review ? AssessmentStatus.COMPLETED : result.status,
    visibility: shown,
    gradingStrategy: result.gradingStrategy,
    score: review?.score ?? (showMarks ? result.score : null),
    maxScore: result.maxScore,
    percentage: review?.percentage ?? (showMarks ? result.percentage : null),
    passed: review?.passed ?? (showMarks ? result.passed : null),
    failureReason: result.failureReason,
    message: review
      ? null
      : (MESSAGES[result.status] ??
        FAILURE_MESSAGES[result.failureReason ?? ''] ??
        null),
    feedback: review ? review.comments : result.feedback,
    evaluatedAt: review ? review.reviewedAt : result.completedAt,
  };

  if (shown === FeedbackVisibility.SCORE_ONLY) return feedback;

  const detailed = shown === FeedbackVisibility.DETAILED;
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
        const revealed = !test.isHidden || reviewer;
        const summary: TestFeedback = {
          position: test.position,
          title: revealed ? (snapshot?.title ?? null) : null,
          isHidden: test.isHidden,
          status: test.status,
          failureReason: test.failureReason,
          marksAwarded: showMarks ? test.marksAwarded : null,
          maxMarks: test.maxMarks,
          message: test.message,
        };
        if (!detailed || !revealed) return summary;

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
