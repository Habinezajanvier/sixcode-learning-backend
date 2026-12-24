import {
  AssessmentStatus,
  GradingStrategy,
  TestCaseResultStatus,
} from '@/common/constants.common';
import type { AssessmentSettings } from '@/database/models/assessment.models';
import type {
  AssessmentEvaluation,
  TestOutcome,
} from '../assessment/evaluation';
import { finalScore, isPassing, scorePercentage } from './score';

export interface TestMarks {
  testCaseId: string;
  maxMarks: number;
  marksAwarded: number;
}

export interface Grade {
  status: AssessmentStatus;
  score: number | null;
  maxScore: number;
  percentage: number | null;
  passed: boolean | null;
  tests: TestMarks[];
}

export class GradingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GradingError';
  }
}

export function gradeAssessment(
  evaluation: AssessmentEvaluation,
  settings: AssessmentSettings,
): Grade {
  const { maxScore } = settings;
  const shares = testShares(evaluation.outcomes, settings);
  const tests = evaluation.outcomes.map((outcome, index) => {
    const maxMarks = finalScore(shares[index], maxScore, settings);

    return {
      testCaseId: outcome.testCaseId,
      maxMarks,
      marksAwarded:
        outcome.status === TestCaseResultStatus.PASSED ? maxMarks : 0,
    };
  });
  const ungraded = {
    score: null,
    maxScore,
    percentage: null,
    passed: null,
    tests,
  };

  if (evaluation.status === 'error') {
    return { status: AssessmentStatus.ERROR, ...ungraded };
  }
  if (
    evaluation.status === 'review' ||
    settings.gradingStrategy === GradingStrategy.MANUAL
  ) {
    return { status: AssessmentStatus.AWAITING_REVIEW, ...ungraded };
  }

  const earned = evaluation.outcomes.reduce(
    (total, outcome, index) =>
      outcome.status === TestCaseResultStatus.PASSED
        ? total + shares[index]
        : total,
    0,
  );
  const score =
    settings.gradingStrategy === GradingStrategy.BINARY
      ? binaryScore(earned, settings)
      : finalScore(earned, maxScore, settings);
  const percentage = scorePercentage(score, maxScore);

  return {
    status: evaluation.requiresManualReview
      ? AssessmentStatus.AWAITING_REVIEW
      : AssessmentStatus.COMPLETED,
    score,
    maxScore,
    percentage,
    passed: isPassing(percentage, settings.passingPercentage),
    tests,
  };
}

function binaryScore(earned: number, settings: AssessmentSettings) {
  const percentage = scorePercentage(earned, settings.maxScore);

  return isPassing(percentage, settings.passingPercentage)
    ? settings.maxScore
    : 0;
}

function testShares(outcomes: TestOutcome[], settings: AssessmentSettings) {
  if (!outcomes.length) return [];
  if (!settings.weightedTestCases) {
    return outcomes.map(() => settings.maxScore / outcomes.length);
  }

  const totalWeight = outcomes.reduce(
    (total, outcome) => total + outcome.weight,
    0,
  );
  if (!(totalWeight > 0)) {
    throw new GradingError(
      'The test cases of a weighted assessment have no weight',
    );
  }

  return outcomes.map(
    (outcome) => (outcome.weight / totalWeight) * settings.maxScore,
  );
}
