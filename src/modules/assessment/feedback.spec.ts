import {
  AssessmentFailureReason,
  AssessmentStatus,
  FeedbackVisibility,
  GradingStrategy,
  TestCaseResultStatus,
  TestFailureReason,
  TestType,
} from '@/common/constants.common';
import type {
  AssessmentResultEntity,
  TestCaseResultEntity,
  TestCaseSnapshot,
} from '@/database/models/assessment.models';
import { assessmentFeedback, type FeedbackRun } from './feedback';

function testCase(
  id: string,
  overrides: Partial<TestCaseSnapshot> = {},
): TestCaseSnapshot {
  return {
    id,
    title: `Title ${id}`,
    description: null,
    testType: TestType.OUTPUT,
    input: `secret input ${id}`,
    expectedOutput: `secret expected ${id}`,
    invocation: null,
    expectedResult: null,
    comparison: null,
    isHidden: false,
    weight: 1,
    position: 0,
    timeLimit: null,
    memoryLimit: null,
    ...overrides,
  } as TestCaseSnapshot;
}

function testResult(
  testCaseId: string,
  overrides: Partial<TestCaseResultEntity> = {},
) {
  return {
    testCaseId,
    position: 0,
    status: TestCaseResultStatus.PASSED,
    failureReason: null,
    marksAwarded: 5,
    maxMarks: 5,
    isHidden: false,
    actualResult: { output: `secret actual ${testCaseId}` },
    execution: { timeMs: 12, memoryKb: 2048, exitCode: 0 },
    message: null,
    ...overrides,
  } as TestCaseResultEntity;
}

function result(
  overrides: Partial<AssessmentResultEntity> = {},
): AssessmentResultEntity {
  return {
    status: AssessmentStatus.COMPLETED,
    gradingStrategy: GradingStrategy.PARTIAL,
    score: 5,
    maxScore: 10,
    percentage: 50,
    passed: false,
    totalTests: 2,
    passedTests: 1,
    failedTests: 1,
    skippedTests: 0,
    erroredTests: 0,
    failureReason: null,
    feedback: null,
    completedAt: new Date('2026-12-24T10:00:00Z'),
    testCaseResults: [
      testResult('hidden', {
        position: 1,
        isHidden: true,
        status: TestCaseResultStatus.FAILED,
        failureReason: TestFailureReason.RUNTIME_ERROR,
        marksAwarded: 0,
        message: 'The program stopped with an error',
      }),
      testResult('visible'),
    ],
    ...overrides,
  } as AssessmentResultEntity;
}

const testCases = [
  testCase('visible'),
  testCase('hidden', { isHidden: true, position: 1 }),
];
const runs: FeedbackRun[] = [
  { testCaseId: 'visible', stderr: 'visible stderr', compileOutput: null },
  { testCaseId: 'hidden', stderr: 'secret stderr', compileOutput: null },
];

const feedback = (
  visibility: FeedbackVisibility,
  overrides: Partial<AssessmentResultEntity> = {},
) =>
  assessmentFeedback({
    result: result(overrides),
    testCases,
    runs,
    visibility,
  });

describe('assessmentFeedback', () => {
  it('shows only the score for score_only', () => {
    expect(feedback(FeedbackVisibility.SCORE_ONLY)).toEqual({
      status: AssessmentStatus.COMPLETED,
      visibility: FeedbackVisibility.SCORE_ONLY,
      gradingStrategy: GradingStrategy.PARTIAL,
      score: 5,
      maxScore: 10,
      percentage: 50,
      passed: false,
      failureReason: null,
      message: null,
      feedback: null,
      evaluatedAt: new Date('2026-12-24T10:00:00Z'),
    });
  });

  it('lists the test outcomes without their content for summary', () => {
    const summary = feedback(FeedbackVisibility.SUMMARY);

    expect(summary.tests).toEqual({
      total: 2,
      passed: 1,
      failed: 1,
      skipped: 0,
      errored: 0,
    });
    expect(summary.testCases).toEqual([
      {
        position: 0,
        title: 'Title visible',
        isHidden: false,
        status: TestCaseResultStatus.PASSED,
        failureReason: null,
        marksAwarded: 5,
        maxMarks: 5,
        message: null,
      },
      {
        position: 1,
        title: null,
        isHidden: true,
        status: TestCaseResultStatus.FAILED,
        failureReason: TestFailureReason.RUNTIME_ERROR,
        marksAwarded: 0,
        maxMarks: 5,
        message: 'The program stopped with an error',
      },
    ]);
  });

  it('shows the details of visible tests only for detailed', () => {
    const [visible, hidden] = feedback(FeedbackVisibility.DETAILED).testCases!;

    expect(visible).toMatchObject({
      input: 'secret input visible',
      expected: 'secret expected visible',
      actual: { output: 'secret actual visible' },
      stderr: 'visible stderr',
      execution: { timeMs: 12, memoryKb: 2048, exitCode: 0 },
    });
    expect(hidden).toEqual({
      position: 1,
      title: null,
      isHidden: true,
      status: TestCaseResultStatus.FAILED,
      failureReason: TestFailureReason.RUNTIME_ERROR,
      marksAwarded: 0,
      maxMarks: 5,
      message: 'The program stopped with an error',
    });
  });

  it('never leaks hidden test content at any visibility', () => {
    for (const visibility of Object.values(FeedbackVisibility)) {
      const text = JSON.stringify(feedback(visibility));

      expect(text).not.toMatch(/secret (input|expected|actual) hidden/);
      expect(text).not.toContain('secret stderr');
      expect(text).not.toContain('Title hidden');
    }
  });

  it('shows nulls for a test missing from the snapshot and the runs', () => {
    const [orphan] = assessmentFeedback({
      result: result({ testCaseResults: [testResult('gone')] }),
      testCases,
      runs,
      visibility: FeedbackVisibility.DETAILED,
    }).testCases!;

    expect(orphan).toMatchObject({
      title: null,
      input: null,
      invocation: null,
      expected: null,
      stderr: null,
    });
  });

  it('lists no test cases when none were recorded', () => {
    const summary = assessmentFeedback({
      result: result({ testCaseResults: undefined }),
      testCases,
      runs: [],
      visibility: FeedbackVisibility.SUMMARY,
    });

    expect(summary).toMatchObject({ testCases: [], compileOutput: null });
  });

  it('shows the call and expected value of a visible function test', () => {
    const [visible] = assessmentFeedback({
      result: result({
        testCaseResults: [testResult('fn', { actualResult: { value: 4 } })],
      }),
      testCases: [
        testCase('fn', {
          testType: TestType.UNIT,
          input: null,
          expectedOutput: null,
          invocation: { functionName: 'add', arguments: [2, 3] },
          expectedResult: { value: 5 },
        }),
      ],
      runs: [],
      visibility: FeedbackVisibility.DETAILED,
    }).testCases!;

    expect(visible).toMatchObject({
      invocation: { functionName: 'add', arguments: [2, 3] },
      expected: { value: 5 },
      actual: { value: 4 },
    });
  });

  it('shows the compiler output', () => {
    const summary = assessmentFeedback({
      result: result({
        score: 0,
        percentage: 0,
        failureReason: AssessmentFailureReason.COMPILATION_ERROR,
      }),
      testCases,
      runs: [
        {
          testCaseId: 'visible',
          stderr: null,
          compileOutput: 'main.c:1: error',
        },
      ],
      visibility: FeedbackVisibility.SUMMARY,
    });

    expect(summary).toMatchObject({
      message: 'Your code did not compile',
      compileOutput: 'main.c:1: error',
    });
  });

  it('explains that the program ran out of time', () => {
    expect(
      feedback(FeedbackVisibility.SCORE_ONLY, {
        failureReason: AssessmentFailureReason.ASSESSMENT_TIMEOUT,
      }),
    ).toMatchObject({
      score: 5,
      failureReason: AssessmentFailureReason.ASSESSMENT_TIMEOUT,
      message: 'Your program ran out of time before every test could run',
    });
  });

  it('hides a provisional score until the review is done', () => {
    const summary = feedback(FeedbackVisibility.SUMMARY, {
      status: AssessmentStatus.AWAITING_REVIEW,
      completedAt: null,
    });

    expect(summary).toMatchObject({
      score: null,
      percentage: null,
      passed: null,
      message: 'Your submission is waiting for a reviewer',
    });
    expect(summary.testCases!.map(({ marksAwarded }) => marksAwarded)).toEqual([
      null,
      null,
    ]);
  });

  it('reports a platform failure without counting it against the learner', () => {
    const summary = feedback(FeedbackVisibility.SCORE_ONLY, {
      status: AssessmentStatus.ERROR,
      score: null,
      percentage: null,
      passed: null,
      failureReason: AssessmentFailureReason.INFRASTRUCTURE_ERROR,
    });

    expect(summary).toMatchObject({
      score: null,
      passed: null,
      failureReason: AssessmentFailureReason.INFRASTRUCTURE_ERROR,
      message: expect.stringContaining('does not count against you'),
    });
  });

  it('shows the reviewer feedback', () => {
    expect(
      feedback(FeedbackVisibility.SCORE_ONLY, { feedback: 'Nice work' })
        .feedback,
    ).toBe('Nice work');
  });

  it('shows the reviewed grade once a review is complete', () => {
    const reviewedAt = new Date('2026-12-24T12:00:00Z');
    const summary = assessmentFeedback({
      result: result({ status: AssessmentStatus.AWAITING_REVIEW }),
      testCases,
      runs,
      visibility: FeedbackVisibility.SUMMARY,
      review: {
        score: 8,
        percentage: 80,
        passed: true,
        comments: 'Well reasoned',
        reviewedAt,
        automatic: false,
      },
    });

    expect(summary).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 8,
      percentage: 80,
      passed: true,
      message: null,
      feedback: 'Well reasoned',
      evaluatedAt: reviewedAt,
    });
    expect(summary.testCases!.map(({ marksAwarded }) => marksAwarded)).toEqual([
      null,
      null,
    ]);
  });

  it('keeps the test marks when the automatic score stands', () => {
    const summary = assessmentFeedback({
      result: result({ status: AssessmentStatus.AWAITING_REVIEW }),
      testCases,
      runs,
      visibility: FeedbackVisibility.SUMMARY,
      review: {
        score: 5,
        percentage: 50,
        passed: false,
        comments: null,
        reviewedAt: new Date('2026-12-24T12:00:00Z'),
        automatic: true,
      },
    });

    expect(summary).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 5,
      feedback: null,
    });
    expect(summary.testCases!.map(({ marksAwarded }) => marksAwarded)).toEqual([
      5, 0,
    ]);
  });

  it('shows reviewers every test in full with the provisional score', () => {
    const view = assessmentFeedback({
      result: result({ status: AssessmentStatus.AWAITING_REVIEW }),
      testCases,
      runs,
      visibility: FeedbackVisibility.SCORE_ONLY,
      reviewer: true,
    });

    expect(view).toMatchObject({
      visibility: FeedbackVisibility.DETAILED,
      score: 5,
      passed: false,
    });
    expect(view.testCases![1]).toMatchObject({
      title: 'Title hidden',
      isHidden: true,
      input: 'secret input hidden',
      expected: 'secret expected hidden',
      actual: { output: 'secret actual hidden' },
      stderr: 'secret stderr',
      marksAwarded: 0,
    });
  });
});
