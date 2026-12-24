import {
  ExecutionFailureReason,
  SubmissionFailureReason,
  TestType,
} from '@/common/constants.common';
import type {
  AssessmentSnapshot,
  TestCaseSnapshot,
} from '@/database/models/assessment.models';
import {
  planRuns,
  retryDelayMs,
  submissionFailureReason,
} from './execution-plan';

function testCase(overrides: Partial<TestCaseSnapshot>): TestCaseSnapshot {
  return {
    id: 'case',
    title: 'Case',
    description: null,
    testType: TestType.OUTPUT,
    input: null,
    expectedOutput: null,
    invocation: null,
    expectedResult: null,
    comparison: null,
    isHidden: false,
    weight: 1,
    position: 0,
    timeLimit: null,
    memoryLimit: null,
    configuration: {},
    ...overrides,
  };
}

describe('planRuns', () => {
  it('runs each function test with its call on stdin', () => {
    const snapshot = {
      testCases: [
        testCase({
          id: 'sum',
          testType: TestType.UNIT,
          invocation: { functionName: 'add', arguments: [1, [2]] },
          timeLimit: 300,
        }),
      ],
    } as AssessmentSnapshot;

    expect(planRuns(snapshot)).toEqual([
      {
        position: 0,
        testCaseId: 'sum',
        stdin: '{"function":"add","arguments":[1,[2]]}',
        timeLimit: 300,
        memoryLimit: null,
      },
    ]);
  });

  it('runs the program once without input when there are no output tests', () => {
    expect(planRuns(null)).toEqual([
      {
        position: 0,
        testCaseId: null,
        stdin: null,
        timeLimit: null,
        memoryLimit: null,
      },
    ]);
  });

  it('runs each output test in order with its input and limits', () => {
    const snapshot = {
      testCases: [
        testCase({ id: 'b', position: 2, input: 'two', timeLimit: 500 }),
        testCase({ id: 'unit', position: 0, testType: TestType.UNIT }),
        testCase({ id: 'a', position: 1, input: 'one', memoryLimit: 64 }),
      ],
    } as AssessmentSnapshot;

    expect(planRuns(snapshot)).toEqual([
      {
        position: 0,
        testCaseId: 'a',
        stdin: 'one',
        timeLimit: null,
        memoryLimit: 64,
      },
      {
        position: 1,
        testCaseId: 'b',
        stdin: 'two',
        timeLimit: 500,
        memoryLimit: null,
      },
    ]);
  });
});

describe('retryDelayMs', () => {
  it('doubles the delay for each attempt up to ten minutes', () => {
    expect([1, 2, 3].map((attempt) => retryDelayMs(attempt, 15_000))).toEqual([
      15_000, 30_000, 60_000,
    ]);
    expect(retryDelayMs(20, 15_000)).toBe(600_000);
  });
});

describe('submissionFailureReason', () => {
  it.each([
    [
      ExecutionFailureReason.PROVIDER_ERROR,
      SubmissionFailureReason.PROVIDER_ERROR,
    ],
    [
      ExecutionFailureReason.INFRASTRUCTURE_TIMEOUT,
      SubmissionFailureReason.INFRASTRUCTURE_TIMEOUT,
    ],
    [ExecutionFailureReason.WORKER_ERROR, SubmissionFailureReason.WORKER_ERROR],
    [ExecutionFailureReason.INVALID_JOB, SubmissionFailureReason.WORKER_ERROR],
  ])('reports %s as %s', (reason, expected) => {
    expect(submissionFailureReason(reason)).toBe(expected);
  });
});
