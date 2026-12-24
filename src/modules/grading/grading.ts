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
  const weights = testWeights(evaluation.outcomes, settings);
  const passed = evaluation.outcomes.map(
    (outcome) => outcome.status === TestCaseResultStatus.PASSED,
  );

  if (
    evaluation.status === 'error' ||
    evaluation.status === 'review' ||
    settings.gradingStrategy === GradingStrategy.MANUAL
  ) {
    const maxMarks = allocate(maxScore, weights, settings.scorePrecision);

    return {
      status:
        evaluation.status === 'error'
          ? AssessmentStatus.ERROR
          : AssessmentStatus.AWAITING_REVIEW,
      score: null,
      maxScore,
      percentage: null,
      passed: null,
      tests: evaluation.outcomes.map((outcome, index) => ({
        testCaseId: outcome.testCaseId,
        maxMarks: maxMarks[index],
        marksAwarded: 0,
      })),
    };
  }

  const totalWeight = sum(weights);
  if (!(totalWeight > 0)) {
    throw new GradingError('An automated assessment needs test cases');
  }
  const passedWeight = sum(weights.filter((_, index) => passed[index]));
  const earned = withoutFloatNoise((passedWeight * maxScore) / totalWeight);
  const score =
    settings.gradingStrategy === GradingStrategy.BINARY
      ? binaryScore(earned, settings)
      : finalScore(earned, maxScore, settings);
  const percentage = scorePercentage(score, maxScore);

  const awarded = allocateGroup(score, weights, passed, settings);
  const lost = allocateGroup(
    withoutFloatNoise(maxScore - score),
    weights,
    passed.map((value) => !value),
    settings,
  );

  return {
    status: evaluation.requiresManualReview
      ? AssessmentStatus.AWAITING_REVIEW
      : AssessmentStatus.COMPLETED,
    score,
    maxScore,
    percentage,
    passed: isPassing(percentage, settings.passingPercentage),
    tests: evaluation.outcomes.map((outcome, index) => ({
      testCaseId: outcome.testCaseId,
      maxMarks: passed[index] ? awarded[index] : lost[index],
      marksAwarded: passed[index] ? awarded[index] : 0,
    })),
  };
}

function binaryScore(earned: number, settings: AssessmentSettings) {
  const percentage = scorePercentage(earned, settings.maxScore);

  return isPassing(percentage, settings.passingPercentage)
    ? settings.maxScore
    : 0;
}

function testWeights(outcomes: TestOutcome[], settings: AssessmentSettings) {
  if (!settings.weightedTestCases) return outcomes.map(() => 1);

  const weights = outcomes.map((outcome) => outcome.weight);
  if (!(sum(weights) > 0)) {
    throw new GradingError(
      'The test cases of a weighted assessment have no weight',
    );
  }

  return weights;
}

function allocateGroup(
  total: number,
  weights: number[],
  members: boolean[],
  settings: AssessmentSettings,
) {
  const groupWeights = weights.map((weight, index) =>
    members[index] ? weight : 0,
  );

  return allocate(total, groupWeights, settings.scorePrecision);
}

function allocate(total: number, weights: number[], precision: number) {
  const scale = 10 ** precision;
  const units = Math.round(total * scale);
  const totalWeight = sum(weights);
  if (units === 0 || totalWeight <= 0) return weights.map(() => 0);

  const exact = weights.map((weight) =>
    withoutFloatNoise((units * weight) / totalWeight),
  );
  const allocated = exact.map(Math.floor);
  const order = exact
    .map((value, index) => ({ index, remainder: value - allocated[index] }))
    .filter(({ remainder }) => remainder > 0)
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);

  for (const { index } of order.slice(0, units - sum(allocated))) {
    allocated[index] += 1;
  }

  return allocated.map((value) => value / scale);
}

function sum(values: number[]) {
  return values.reduce((total, value) => total + value, 0);
}

function withoutFloatNoise(value: number) {
  return Number(value.toPrecision(12));
}
