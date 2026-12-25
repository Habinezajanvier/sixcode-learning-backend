import {
  AssessmentFailureReason,
  AssessmentType,
  ExecutionRunStatus,
  TestCaseResultStatus,
  TestFailureReason,
} from '@/common/constants.common';
import type {
  AssessmentSettings,
  TestCaseSnapshot,
  TestExecutionSummary,
} from '@/database/models/assessment.models';
import type { ExecutionRunEntity } from '@/database/models/execution.models';
import { isAutomatedAssessment } from '../assessment-profiles/assessment-rules';
import { outputMatches, valuesMatch } from './comparison';
import { functionResult } from './function-harness';

export type EvaluatedRun = Pick<
  ExecutionRunEntity,
  'testCaseId' | 'status' | 'stdout' | 'exitCode' | 'timeMs' | 'memoryKb'
>;

export interface EvaluationInput {
  settings: AssessmentSettings;
  testCases: TestCaseSnapshot[];
  runs: EvaluatedRun[];
  timeBudgetExhausted?: boolean;
}

export interface TestOutcome {
  testCaseId: string;
  position: number;
  status: TestCaseResultStatus;
  failureReason: TestFailureReason | null;
  isHidden: boolean;
  weight: number;
  actualResult: unknown;
  execution: TestExecutionSummary | null;
  message: string | null;
}

export interface AssessmentEvaluation {
  status: 'evaluated' | 'review' | 'error';
  failureReason: AssessmentFailureReason | null;
  requiresManualReview: boolean;
  outcomes: TestOutcome[];
  totalTests: number;
  passedTests: number;
  failedTests: number;
  skippedTests: number;
  erroredTests: number;
}

export class AssessmentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssessmentError';
  }
}

const RUN_FAILURES: Partial<Record<ExecutionRunStatus, TestFailureReason>> = {
  [ExecutionRunStatus.COMPILATION_ERROR]: TestFailureReason.COMPILATION_ERROR,
  [ExecutionRunStatus.RUNTIME_ERROR]: TestFailureReason.RUNTIME_ERROR,
  [ExecutionRunStatus.TIME_LIMIT_EXCEEDED]:
    TestFailureReason.TIME_LIMIT_EXCEEDED,
  [ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED]:
    TestFailureReason.MEMORY_LIMIT_EXCEEDED,
  [ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED]:
    TestFailureReason.OUTPUT_LIMIT_EXCEEDED,
};

const MESSAGES: Record<TestFailureReason, string> = {
  [TestFailureReason.WRONG_ANSWER]:
    'The result does not match the expected result',
  [TestFailureReason.COMPILATION_ERROR]: 'The program did not compile',
  [TestFailureReason.RUNTIME_ERROR]: 'The program stopped with an error',
  [TestFailureReason.TIME_LIMIT_EXCEEDED]: 'The program ran out of time',
  [TestFailureReason.MEMORY_LIMIT_EXCEEDED]: 'The program ran out of memory',
  [TestFailureReason.OUTPUT_LIMIT_EXCEEDED]:
    'The program printed too much output',
  [TestFailureReason.INFRASTRUCTURE_ERROR]:
    'The test could not be run because of a platform problem',
};

const OUT_OF_TIME = 'Not run because the assessment ran out of time';

export function evaluateAssessment({
  settings,
  testCases,
  runs,
  timeBudgetExhausted = false,
}: EvaluationInput): AssessmentEvaluation {
  const ordered = [...testCases].sort((a, b) => a.position - b.position);
  const automated = isAutomatedAssessment(settings.assessmentType);

  if (automated && !ordered.length) {
    throw new AssessmentError('The assessment has no test cases');
  }

  const compiled = !runs.some(
    (run) => run.status === ExecutionRunStatus.COMPILATION_ERROR,
  );
  const byTest = new Map(runs.map((run) => [run.testCaseId, run]));
  const outcomes: TestOutcome[] = [];
  let stopped = false;

  for (const testCase of ordered) {
    const run = byTest.get(testCase.id);
    const outcome: TestOutcome = {
      testCaseId: testCase.id,
      position: testCase.position,
      isHidden: testCase.isHidden,
      weight: testCase.weight,
      execution: run ? summary(run) : null,
      ...(!automated
        ? skipped('Assessed by a reviewer')
        : stopped
          ? skipped('Skipped after an earlier test failed')
          : !compiled
            ? failed(TestFailureReason.COMPILATION_ERROR)
            : !run && timeBudgetExhausted
              ? {
                  ...failed(TestFailureReason.TIME_LIMIT_EXCEEDED),
                  message: OUT_OF_TIME,
                }
              : judge(testCase, run, settings)),
    };

    outcomes.push(outcome);
    if (
      settings.stopOnFirstFailure &&
      outcome.status === TestCaseResultStatus.FAILED
    ) {
      stopped = true;
    }
  }

  const count = (status: TestCaseResultStatus) =>
    outcomes.filter((outcome) => outcome.status === status).length;
  const erroredTests = count(TestCaseResultStatus.ERROR);

  return {
    status: !automated ? 'review' : erroredTests ? 'error' : 'evaluated',
    failureReason: erroredTests
      ? AssessmentFailureReason.INFRASTRUCTURE_ERROR
      : automated && !compiled
        ? AssessmentFailureReason.COMPILATION_ERROR
        : outcomes.some((outcome) => outcome.message === OUT_OF_TIME)
          ? AssessmentFailureReason.ASSESSMENT_TIMEOUT
          : null,
    requiresManualReview: !automated || settings.requiresManualReview,
    outcomes,
    totalTests: outcomes.length,
    passedTests: count(TestCaseResultStatus.PASSED),
    failedTests: count(TestCaseResultStatus.FAILED),
    skippedTests: count(TestCaseResultStatus.SKIPPED),
    erroredTests,
  };
}

type Verdict = Pick<
  TestOutcome,
  'status' | 'failureReason' | 'actualResult' | 'message'
>;

function judge(
  testCase: TestCaseSnapshot,
  run: EvaluatedRun | undefined,
  settings: AssessmentSettings,
): Verdict {
  if (!run || run.status === ExecutionRunStatus.INTERNAL_ERROR) {
    return {
      status: TestCaseResultStatus.ERROR,
      failureReason: TestFailureReason.INFRASTRUCTURE_ERROR,
      actualResult: null,
      message: MESSAGES[TestFailureReason.INFRASTRUCTURE_ERROR],
    };
  }

  const failure = RUN_FAILURES[run.status];
  if (failure) return failed(failure);

  const comparison = testCase.comparison ?? settings.comparison;

  if (settings.assessmentType === AssessmentType.FUNCTION) {
    const result = functionResult(run.stdout);
    if (!result.returned) {
      return {
        ...failed(TestFailureReason.RUNTIME_ERROR),
        message: 'The function did not return a result',
      };
    }

    const actualResult = { value: result.value };
    return valuesMatch(result.value, testCase.expectedResult?.value, comparison)
      ? passed(actualResult)
      : { ...failed(TestFailureReason.WRONG_ANSWER), actualResult };
  }

  const actualResult = { output: run.stdout ?? '' };
  return outputMatches(run.stdout, testCase.expectedOutput ?? '', comparison)
    ? passed(actualResult)
    : { ...failed(TestFailureReason.WRONG_ANSWER), actualResult };
}

function passed(actualResult: unknown): Verdict {
  return {
    status: TestCaseResultStatus.PASSED,
    failureReason: null,
    actualResult,
    message: null,
  };
}

function failed(reason: TestFailureReason): Verdict {
  return {
    status: TestCaseResultStatus.FAILED,
    failureReason: reason,
    actualResult: null,
    message: MESSAGES[reason],
  };
}

function skipped(message: string): Verdict {
  return {
    status: TestCaseResultStatus.SKIPPED,
    failureReason: null,
    actualResult: null,
    message,
  };
}

function summary(run: EvaluatedRun): TestExecutionSummary {
  return { timeMs: run.timeMs, memoryKb: run.memoryKb, exitCode: run.exitCode };
}
