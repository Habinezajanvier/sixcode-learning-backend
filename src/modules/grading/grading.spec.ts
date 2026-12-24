import {
  AssessmentFailureReason,
  AssessmentStatus,
  AssessmentType,
  ComparisonMode,
  FeedbackVisibility,
  GradingStrategy,
  RoundingMode,
  TestCaseResultStatus,
  TestFailureReason,
} from '@/common/constants.common';
import type { AssessmentSettings } from '@/database/models/assessment.models';
import type {
  AssessmentEvaluation,
  TestOutcome,
} from '../assessment/evaluation';
import { type Grade, GradingError, gradeAssessment } from './grading';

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

function evaluation(
  statuses: TestCaseResultStatus[],
  overrides: Partial<AssessmentEvaluation> = {},
  weights: number[] = [],
): AssessmentEvaluation {
  const outcomes: TestOutcome[] = statuses.map((status, index) => ({
    testCaseId: `t${index + 1}`,
    position: index,
    status,
    failureReason: status === FAILED ? TestFailureReason.WRONG_ANSWER : null,
    isHidden: false,
    weight: weights[index] ?? 1,
    actualResult: null,
    execution: null,
    message: null,
  }));
  const count = (status: TestCaseResultStatus) =>
    statuses.filter((value) => value === status).length;

  return {
    status: 'evaluated',
    failureReason: null,
    requiresManualReview: false,
    outcomes,
    totalTests: statuses.length,
    passedTests: count(PASSED),
    failedTests: count(FAILED),
    skippedTests: count(SKIPPED),
    erroredTests: count(ERROR),
    ...overrides,
  };
}

function total(grade: Grade, key: 'maxMarks' | 'marksAwarded') {
  return (
    Math.round(grade.tests.reduce((sum, test) => sum + test[key], 0) * 100) /
    100
  );
}

describe('gradeAssessment', () => {
  it('gives each test an equal share and awards the passed ones', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, FAILED, PASSED]),
      settings(),
    );

    expect(grade).toEqual({
      status: AssessmentStatus.COMPLETED,
      score: 6.67,
      maxScore: 10,
      percentage: 66.7,
      passed: false,
      tests: [
        { testCaseId: 't1', maxMarks: 3.34, marksAwarded: 3.34 },
        { testCaseId: 't2', maxMarks: 3.33, marksAwarded: 0 },
        { testCaseId: 't3', maxMarks: 3.33, marksAwarded: 3.33 },
      ],
    });
  });

  it('awards the full maximum when every test passes', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, PASSED, PASSED]),
      settings({ roundingMode: RoundingMode.DOWN }),
    );

    expect(grade).toMatchObject({ score: 10, percentage: 100, passed: true });
    expect(grade.tests.map(({ marksAwarded }) => marksAwarded)).toEqual([
      3.34, 3.33, 3.33,
    ]);
  });

  it.each([
    [[PASSED, FAILED, PASSED], RoundingMode.HALF_UP, 2],
    [[PASSED, FAILED, FAILED], RoundingMode.UP, 2],
    [[FAILED, FAILED, PASSED], RoundingMode.UP, 1],
    [
      [PASSED, PASSED, FAILED, PASSED, FAILED, PASSED, FAILED],
      RoundingMode.DOWN,
      0,
    ],
  ])(
    'splits the score over the passed tests and the rest over the others (%#)',
    (statuses, roundingMode, scorePrecision) => {
      const grade = gradeAssessment(
        evaluation(statuses),
        settings({ roundingMode, scorePrecision }),
      );

      expect(total(grade, 'marksAwarded')).toBe(grade.score);
      expect(total(grade, 'maxMarks')).toBe(10);
      grade.tests.forEach((test, index) => {
        expect(test.marksAwarded).toBeLessThanOrEqual(test.maxMarks);
        if (statuses[index] !== PASSED) expect(test.marksAwarded).toBe(0);
      });
    },
  );

  it('does not lose marks to floating-point error', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, FAILED], {}, [29, 71]),
      settings({
        weightedTestCases: true,
        maxScore: 100,
        roundingMode: RoundingMode.DOWN,
      }),
    );

    expect(grade.score).toBe(29);
  });

  it('passes at the configured passing percentage', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, PASSED, FAILED, FAILED]),
      settings({ passingPercentage: 50 }),
    );

    expect(grade).toMatchObject({ score: 5, percentage: 50, passed: true });
  });

  it('weights tests relative to the total weight', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, FAILED, PASSED], {}, [1, 2, 5]),
      settings({ weightedTestCases: true, maxScore: 40 }),
    );

    expect(grade.score).toBe(30);
    expect(grade.tests.map(({ maxMarks }) => maxMarks)).toEqual([5, 10, 25]);
    expect(grade.tests.map(({ marksAwarded }) => marksAwarded)).toEqual([
      5, 0, 25,
    ]);
  });

  it('rejects a weighted assessment without weight', () => {
    expect(() =>
      gradeAssessment(
        evaluation([PASSED], {}, [0]),
        settings({ weightedTestCases: true }),
      ),
    ).toThrow(GradingError);
  });

  it('scores skipped tests as zero while keeping their share', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, FAILED, SKIPPED, SKIPPED]),
      settings({ stopOnFirstFailure: true }),
    );

    expect(grade.score).toBe(2.5);
    expect(grade.tests[2]).toEqual({
      testCaseId: 't3',
      maxMarks: 2.5,
      marksAwarded: 0,
    });
  });

  it('applies the rounding mode and precision', () => {
    const outcome = evaluation([PASSED, FAILED, FAILED]);

    expect(
      gradeAssessment(
        outcome,
        settings({ roundingMode: RoundingMode.UP, scorePrecision: 1 }),
      ).score,
    ).toBe(3.4);
    expect(
      gradeAssessment(
        outcome,
        settings({ roundingMode: RoundingMode.DOWN, scorePrecision: 0 }),
      ).score,
    ).toBe(3);
  });

  it('never awards more than the maximum', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, PASSED, PASSED]),
      settings({ roundingMode: RoundingMode.UP, maxScore: 1 }),
    );

    expect(grade.score).toBe(1);
    expect(total(grade, 'marksAwarded')).toBe(1);
  });

  describe('binary', () => {
    it('awards full marks when the assessment passes', () => {
      const grade = gradeAssessment(
        evaluation([PASSED, PASSED]),
        settings({ gradingStrategy: GradingStrategy.BINARY }),
      );

      expect(grade).toMatchObject({ score: 10, percentage: 100, passed: true });
    });

    it('awards nothing when a test fails', () => {
      const grade = gradeAssessment(
        evaluation([PASSED, FAILED]),
        settings({ gradingStrategy: GradingStrategy.BINARY }),
      );

      expect(grade).toMatchObject({ score: 0, percentage: 0, passed: false });
      expect(grade.tests).toEqual([
        { testCaseId: 't1', maxMarks: 0, marksAwarded: 0 },
        { testCaseId: 't2', maxMarks: 10, marksAwarded: 0 },
      ]);
    });

    it('uses the passing percentage as the threshold', () => {
      const grade = gradeAssessment(
        evaluation([PASSED, PASSED, PASSED, FAILED]),
        settings({
          gradingStrategy: GradingStrategy.BINARY,
          passingPercentage: 75,
        }),
      );

      expect(grade).toMatchObject({ score: 10, passed: true });
      expect(grade.tests.map(({ maxMarks }) => maxMarks)).toEqual([
        3.34, 3.33, 3.33, 0,
      ]);
      expect(total(grade, 'marksAwarded')).toBe(10);
    });
  });

  it('scores a compilation error as zero', () => {
    const grade = gradeAssessment(
      evaluation([FAILED, FAILED], {
        failureReason: AssessmentFailureReason.COMPILATION_ERROR,
      }),
      settings(),
    );

    expect(grade).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 0,
      percentage: 0,
      passed: false,
    });
  });

  it('leaves an infrastructure failure ungraded', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, ERROR], {
        status: 'error',
        failureReason: AssessmentFailureReason.INFRASTRUCTURE_ERROR,
      }),
      settings(),
    );

    expect(grade).toMatchObject({
      status: AssessmentStatus.ERROR,
      score: null,
      percentage: null,
      passed: null,
      tests: [
        { testCaseId: 't1', maxMarks: 5, marksAwarded: 0 },
        { testCaseId: 't2', maxMarks: 5, marksAwarded: 0 },
      ],
    });
  });

  it('leaves manual grading to a reviewer', () => {
    const grade = gradeAssessment(
      evaluation([SKIPPED], { status: 'review', requiresManualReview: true }),
      settings({
        assessmentType: AssessmentType.CUSTOM,
        gradingStrategy: GradingStrategy.MANUAL,
      }),
    );

    expect(grade).toMatchObject({
      status: AssessmentStatus.AWAITING_REVIEW,
      score: null,
      passed: null,
    });
  });

  it('grades a manual assessment without test cases', () => {
    const grade = gradeAssessment(
      evaluation([], { status: 'review', requiresManualReview: true }),
      settings({
        assessmentType: AssessmentType.CUSTOM,
        gradingStrategy: GradingStrategy.MANUAL,
      }),
    );

    expect(grade).toMatchObject({
      status: AssessmentStatus.AWAITING_REVIEW,
      tests: [],
    });
  });

  it('refuses an automated assessment without test cases', () => {
    expect(() => gradeAssessment(evaluation([]), settings())).toThrow(
      GradingError,
    );
  });

  it('keeps a provisional score while a review is required', () => {
    const grade = gradeAssessment(
      evaluation([PASSED, FAILED], { requiresManualReview: true }),
      settings({ requiresManualReview: true }),
    );

    expect(grade).toMatchObject({
      status: AssessmentStatus.AWAITING_REVIEW,
      score: 5,
      passed: false,
    });
  });
});
