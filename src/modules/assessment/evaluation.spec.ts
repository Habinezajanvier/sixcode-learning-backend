import {
  AssessmentFailureReason,
  AssessmentType,
  ComparisonMode,
  ExecutionRunStatus,
  FeedbackVisibility,
  GradingStrategy,
  RoundingMode,
  TestCaseResultStatus,
  TestFailureReason,
  TestType,
} from '@/common/constants.common';
import type {
  AssessmentSettings,
  TestCaseSnapshot,
} from '@/database/models/assessment.models';
import {
  AssessmentError,
  type EvaluatedRun,
  evaluateAssessment,
} from './evaluation';
import { RESULT_MARKER } from './function-harness';

const { PASSED, FAILED, ERROR, SKIPPED } = TestCaseResultStatus;

function settings(
  overrides: Partial<AssessmentSettings> = {},
): AssessmentSettings {
  return {
    assessmentType: AssessmentType.OUTPUT_MATCH,
    gradingStrategy: GradingStrategy.PARTIAL,
    passingPercentage: 100,
    weightedTestCases: false,
    scorePrecision: 2,
    roundingMode: RoundingMode.HALF_UP,
    stopOnFirstFailure: false,
    feedbackVisibility: FeedbackVisibility.SUMMARY,
    requiresManualReview: false,
    comparison: { mode: ComparisonMode.TRIMMED, caseSensitive: true },
    timeout: 60000,
    configuration: {},
    maxScore: 10,
    ...overrides,
  };
}

function testCase(
  id: string,
  overrides: Partial<TestCaseSnapshot> = {},
): TestCaseSnapshot {
  return {
    id,
    title: id,
    description: null,
    testType: TestType.OUTPUT,
    input: `${id} in`,
    expectedOutput: `${id} out`,
    invocation: null,
    expectedResult: null,
    comparison: null,
    isHidden: false,
    weight: 1,
    position: Number(id.replace(/\D/g, '')) || 0,
    timeLimit: null,
    memoryLimit: null,
    configuration: {},
    ...overrides,
  };
}

function run(
  testCaseId: string,
  overrides: Partial<EvaluatedRun> = {},
): EvaluatedRun {
  return {
    testCaseId,
    status: ExecutionRunStatus.COMPLETED,
    stdout: `${testCaseId} out\n`,
    exitCode: 0,
    timeMs: 12,
    memoryKb: 3000,
    ...overrides,
  };
}

const statuses = (evaluation: ReturnType<typeof evaluateAssessment>) =>
  evaluation.outcomes.map((outcome) => [
    outcome.testCaseId,
    outcome.status,
    outcome.failureReason,
  ]);

describe('evaluateAssessment', () => {
  it('passes matching outputs and records how each test ran', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [
        testCase('t2'),
        testCase('t1', { isHidden: true, weight: 3 }),
      ],
      runs: [run('t1'), run('t2')],
    });

    expect(evaluation).toMatchObject({
      status: 'evaluated',
      failureReason: null,
      requiresManualReview: false,
      totalTests: 2,
      passedTests: 2,
      failedTests: 0,
    });
    expect(evaluation.outcomes[0]).toEqual({
      testCaseId: 't1',
      position: 1,
      status: PASSED,
      failureReason: null,
      isHidden: true,
      weight: 3,
      actualResult: { output: 't1 out\n' },
      execution: { timeMs: 12, memoryKb: 3000, exitCode: 0 },
      message: null,
    });
  });

  it('fails a wrong answer without revealing the expected output', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1', { isHidden: true })],
      runs: [run('t1', { stdout: 'nope\n' })],
    });

    expect(evaluation.outcomes[0]).toMatchObject({
      status: FAILED,
      failureReason: TestFailureReason.WRONG_ANSWER,
      actualResult: { output: 'nope\n' },
      message: 'The result does not match the expected result',
    });
    expect(JSON.stringify(evaluation)).not.toContain('t1 out');
  });

  it('treats a program that printed nothing as empty output', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [
        testCase('t1', { expectedOutput: null }),
        testCase('t2', { expectedOutput: 'something' }),
      ],
      runs: [run('t1', { stdout: null }), run('t2', { stdout: null })],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', PASSED, null],
      ['t2', FAILED, TestFailureReason.WRONG_ANSWER],
    ]);
    expect(evaluation.outcomes.map((outcome) => outcome.actualResult)).toEqual([
      { output: '' },
      { output: '' },
    ]);
  });

  it("uses a test case's own comparison before the exercise's", () => {
    const evaluation = evaluateAssessment({
      settings: settings({
        comparison: { mode: ComparisonMode.EXACT, caseSensitive: true },
      }),
      testCases: [
        testCase('t1'),
        testCase('t2', {
          comparison: { mode: ComparisonMode.TRIMMED, caseSensitive: false },
        }),
      ],
      runs: [run('t1'), run('t2', { stdout: 'T2 OUT\n' })],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', FAILED, TestFailureReason.WRONG_ANSWER],
      ['t2', PASSED, null],
    ]);
  });

  it.each([
    [ExecutionRunStatus.RUNTIME_ERROR, TestFailureReason.RUNTIME_ERROR],
    [
      ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
      TestFailureReason.TIME_LIMIT_EXCEEDED,
    ],
    [
      ExecutionRunStatus.MEMORY_LIMIT_EXCEEDED,
      TestFailureReason.MEMORY_LIMIT_EXCEEDED,
    ],
    [
      ExecutionRunStatus.OUTPUT_LIMIT_EXCEEDED,
      TestFailureReason.OUTPUT_LIMIT_EXCEEDED,
    ],
  ])('fails a run that ended with %s', (status, reason) => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1')],
      runs: [run('t1', { status, stdout: 't1 out\n' })],
    });

    expect(statuses(evaluation)).toEqual([['t1', FAILED, reason]]);
    expect(evaluation.status).toBe('evaluated');
  });

  it('fails every test when the program does not compile', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1'), testCase('t2')],
      runs: [run('t1', { status: ExecutionRunStatus.COMPILATION_ERROR })],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', FAILED, TestFailureReason.COMPILATION_ERROR],
      ['t2', FAILED, TestFailureReason.COMPILATION_ERROR],
    ]);
    expect(evaluation).toMatchObject({
      status: 'evaluated',
      failureReason: AssessmentFailureReason.COMPILATION_ERROR,
    });
  });

  it('never counts a platform problem as a wrong answer', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1'), testCase('t2'), testCase('t3')],
      runs: [
        run('t1'),
        run('t2', { status: ExecutionRunStatus.INTERNAL_ERROR }),
      ],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', PASSED, null],
      ['t2', ERROR, TestFailureReason.INFRASTRUCTURE_ERROR],
      ['t3', ERROR, TestFailureReason.INFRASTRUCTURE_ERROR],
    ]);
    expect(evaluation).toMatchObject({
      status: 'error',
      failureReason: AssessmentFailureReason.INFRASTRUCTURE_ERROR,
      erroredTests: 2,
      failedTests: 0,
    });
  });

  it('fails the tests that never ran once the assessment ran out of time', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1'), testCase('t2'), testCase('t3')],
      runs: [run('t1'), run('t2', { stdout: 'wrong' })],
      timeBudgetExhausted: true,
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', PASSED, null],
      ['t2', FAILED, TestFailureReason.WRONG_ANSWER],
      ['t3', FAILED, TestFailureReason.TIME_LIMIT_EXCEEDED],
    ]);
    expect(evaluation).toMatchObject({
      status: 'evaluated',
      failureReason: AssessmentFailureReason.ASSESSMENT_TIMEOUT,
      failedTests: 2,
      erroredTests: 0,
    });
    expect(evaluation.outcomes[2].message).toBe(
      'Not run because the assessment ran out of time',
    );
  });

  it('reports a compilation error before running out of time', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1'), testCase('t2')],
      runs: [run('t1', { status: ExecutionRunStatus.COMPILATION_ERROR })],
      timeBudgetExhausted: true,
    });

    expect(evaluation.failureReason).toBe(
      AssessmentFailureReason.COMPILATION_ERROR,
    );
  });

  it('skips the tests after the first failure when configured', () => {
    const evaluation = evaluateAssessment({
      settings: settings({ stopOnFirstFailure: true }),
      testCases: [
        testCase('t1'),
        testCase('t2'),
        testCase('t3'),
        testCase('t4'),
      ],
      runs: [
        run('t1'),
        run('t2', { stdout: 'wrong' }),
        run('t3'),
        run('t4', { status: ExecutionRunStatus.INTERNAL_ERROR }),
      ],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', PASSED, null],
      ['t2', FAILED, TestFailureReason.WRONG_ANSWER],
      ['t3', SKIPPED, null],
      ['t4', SKIPPED, null],
    ]);
    expect(evaluation).toMatchObject({
      status: 'evaluated',
      skippedTests: 2,
      erroredTests: 0,
    });
    expect(evaluation.outcomes[2].message).toBe(
      'Skipped after an earlier test failed',
    );
  });

  it('runs every test without stop on first failure', () => {
    const evaluation = evaluateAssessment({
      settings: settings(),
      testCases: [testCase('t1'), testCase('t2')],
      runs: [run('t1', { stdout: 'wrong' }), run('t2')],
    });

    expect(statuses(evaluation)).toEqual([
      ['t1', FAILED, TestFailureReason.WRONG_ANSWER],
      ['t2', PASSED, null],
    ]);
  });

  describe('function assessments', () => {
    const functionSettings = settings({
      assessmentType: AssessmentType.FUNCTION,
      comparison: {
        mode: ComparisonMode.STRUCTURAL,
        caseSensitive: true,
        numericTolerance: 0.01,
      },
    });
    const unit = (id: string, value: unknown) =>
      testCase(id, {
        testType: TestType.UNIT,
        input: null,
        expectedOutput: null,
        invocation: { functionName: 'f', arguments: [] },
        expectedResult: { value },
      });
    const returned = (id: string, value: unknown) =>
      run(id, { stdout: `log\n${RESULT_MARKER}${JSON.stringify(value)}\n` });

    it('compares the returned value structurally', () => {
      const evaluation = evaluateAssessment({
        settings: functionSettings,
        testCases: [
          unit('t1', { a: [1, 2] }),
          unit('t2', 3.14),
          unit('t3', 'x'),
        ],
        runs: [
          returned('t1', { a: [1, 2] }),
          returned('t2', 3.141),
          returned('t3', 'y'),
        ],
      });

      expect(statuses(evaluation)).toEqual([
        ['t1', PASSED, null],
        ['t2', PASSED, null],
        ['t3', FAILED, TestFailureReason.WRONG_ANSWER],
      ]);
      expect(evaluation.outcomes[2].actualResult).toEqual({ value: 'y' });
    });

    it('fails a function that returned nothing', () => {
      const evaluation = evaluateAssessment({
        settings: functionSettings,
        testCases: [unit('t1', 1)],
        runs: [run('t1', { stdout: 'printed only\n' })],
      });

      expect(evaluation.outcomes[0]).toMatchObject({
        status: FAILED,
        failureReason: TestFailureReason.RUNTIME_ERROR,
        message: 'The function did not return a result',
      });
    });

    it('accepts an expected null result', () => {
      const evaluation = evaluateAssessment({
        settings: functionSettings,
        testCases: [unit('t1', null)],
        runs: [returned('t1', null)],
      });

      expect(evaluation.passedTests).toBe(1);
    });
  });

  it('leaves assessments without an evaluator to a reviewer', () => {
    const evaluation = evaluateAssessment({
      settings: settings({
        assessmentType: AssessmentType.CUSTOM,
        gradingStrategy: GradingStrategy.MANUAL,
        requiresManualReview: true,
      }),
      testCases: [testCase('t1')],
      runs: [run('t1', { stdout: 'anything' })],
    });

    expect(evaluation).toMatchObject({
      status: 'review',
      requiresManualReview: true,
      skippedTests: 1,
    });
    expect(evaluation.outcomes[0].message).toBe('Assessed by a reviewer');
  });

  it('flags manual review on an automated assessment', () => {
    expect(
      evaluateAssessment({
        settings: settings({ requiresManualReview: true }),
        testCases: [testCase('t1')],
        runs: [run('t1')],
      }),
    ).toMatchObject({ status: 'evaluated', requiresManualReview: true });
  });

  it('refuses an automated assessment without test cases', () => {
    expect(() =>
      evaluateAssessment({ settings: settings(), testCases: [], runs: [] }),
    ).toThrow(AssessmentError);
  });
});
