import {
  AssessmentFailureReason,
  AssessmentStatus,
  AssessmentType,
  ComparisonMode,
  ExecutionRunStatus,
  FeedbackVisibility,
  GradingStrategy,
  RoundingMode,
  TestFailureReason,
  TestType,
} from '@/common/constants.common';
import type {
  AssessmentSettings,
  TestCaseSnapshot,
} from '@/database/models/assessment.models';
import {
  type EvaluatedRun,
  evaluateAssessment,
} from '../assessment/evaluation';
import { gradeAssessment } from './grading';

const settings = (
  overrides: Partial<AssessmentSettings> = {},
): AssessmentSettings => ({
  assessmentType: AssessmentType.OUTPUT_MATCH,
  gradingStrategy: GradingStrategy.PARTIAL,
  passingPercentage: 60,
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
});

const testCases = (count: number, weights: number[] = []): TestCaseSnapshot[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `t${index}`,
    title: `t${index}`,
    description: null,
    testType: TestType.OUTPUT,
    input: `in ${index}`,
    expectedOutput: `out ${index}`,
    invocation: null,
    expectedResult: null,
    comparison: null,
    isHidden: index % 2 === 1,
    weight: weights[index] ?? 1,
    position: index,
    timeLimit: null,
    memoryLimit: null,
    configuration: {},
  }));

type Run = 'pass' | 'wrong' | ExecutionRunStatus;

const runs = (...outcomes: Run[]): EvaluatedRun[] =>
  outcomes.map((outcome, index) => ({
    testCaseId: `t${index}`,
    status:
      outcome === 'pass' || outcome === 'wrong'
        ? ExecutionRunStatus.COMPLETED
        : outcome,
    stdout: outcome === 'pass' ? `out ${index}\n` : 'nope\n',
    exitCode: 0,
    timeMs: 10,
    memoryKb: 1000,
  }));

function grade(
  outcomes: Run[],
  overrides: Partial<AssessmentSettings> = {},
  weights: number[] = [],
) {
  const rules = settings(overrides);
  const evaluation = evaluateAssessment({
    settings: rules,
    testCases: testCases(outcomes.length, weights),
    runs: runs(...outcomes),
  });

  return { evaluation, grade: gradeAssessment(evaluation, rules) };
}

describe('evaluating and grading a submission', () => {
  it('gives full marks when every test passes', () => {
    expect(grade(['pass', 'pass', 'pass']).grade).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 10,
      percentage: 100,
      passed: true,
    });
  });

  it('gives zero when every test fails', () => {
    expect(grade(['wrong', 'wrong']).grade).toMatchObject({
      score: 0,
      percentage: 0,
      passed: false,
    });
  });

  it('awards partial marks for the tests that passed', () => {
    expect(grade(['pass', 'wrong', 'pass', 'pass']).grade).toMatchObject({
      score: 7.5,
      passed: true,
    });
  });

  it('awards weighted marks by relative weight', () => {
    expect(
      grade(['pass', 'wrong'], { weightedTestCases: true }, [3, 1]).grade,
    ).toMatchObject({ score: 7.5, passed: true });
  });

  it('gives nothing under binary grading unless the submission passes', () => {
    const binary = { gradingStrategy: GradingStrategy.BINARY };

    expect(grade(['pass', 'pass', 'wrong'], binary).grade).toMatchObject({
      score: 10,
      passed: true,
    });
    expect(grade(['pass', 'wrong', 'wrong'], binary).grade).toMatchObject({
      score: 0,
      passed: false,
    });
  });

  it('decides passing at the passing percentage', () => {
    expect(
      grade(['pass', 'pass', 'pass', 'wrong', 'wrong']).grade,
    ).toMatchObject({ percentage: 60, passed: true });
    expect(grade(['pass', 'wrong', 'wrong']).grade).toMatchObject({
      passed: false,
    });
  });

  it('scores the tests after the first failure as zero when configured', () => {
    const { evaluation, grade: result } = grade(['pass', 'wrong', 'pass'], {
      stopOnFirstFailure: true,
    });

    expect(evaluation).toMatchObject({ skippedTests: 1 });
    expect(result.score).toBe(3.33);
  });

  it('scores a compilation error as zero for every test', () => {
    const { evaluation, grade: result } = grade([
      ExecutionRunStatus.COMPILATION_ERROR,
      ExecutionRunStatus.COMPILATION_ERROR,
    ]);

    expect(evaluation.failureReason).toBe(
      AssessmentFailureReason.COMPILATION_ERROR,
    );
    expect(result).toMatchObject({ score: 0, passed: false });
  });

  it('fails runtime errors and timeouts while keeping the other marks', () => {
    const { evaluation, grade: result } = grade([
      'pass',
      ExecutionRunStatus.RUNTIME_ERROR,
      ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
      'pass',
    ]);

    expect(evaluation.outcomes.map((outcome) => outcome.failureReason)).toEqual(
      [
        null,
        TestFailureReason.RUNTIME_ERROR,
        TestFailureReason.TIME_LIMIT_EXCEEDED,
        null,
      ],
    );
    expect(result).toMatchObject({ score: 5, passed: false });
  });

  it('fails the tests left unrun when the assessment ran out of time', () => {
    const rules = settings();
    const evaluation = evaluateAssessment({
      settings: rules,
      testCases: testCases(4),
      runs: runs('pass', 'pass'),
      timeBudgetExhausted: true,
    });

    expect(evaluation.failureReason).toBe(
      AssessmentFailureReason.ASSESSMENT_TIMEOUT,
    );
    expect(
      evaluation.outcomes.slice(2).map((test) => test.failureReason),
    ).toEqual([
      TestFailureReason.TIME_LIMIT_EXCEEDED,
      TestFailureReason.TIME_LIMIT_EXCEEDED,
    ]);
    expect(gradeAssessment(evaluation, rules)).toMatchObject({
      status: AssessmentStatus.COMPLETED,
      score: 5,
      passed: false,
    });
  });

  it('never counts an infrastructure failure as a wrong answer', () => {
    const { evaluation, grade: result } = grade([
      'pass',
      ExecutionRunStatus.INTERNAL_ERROR,
    ]);

    expect(evaluation.failureReason).toBe(
      AssessmentFailureReason.INFRASTRUCTURE_ERROR,
    );
    expect(result).toMatchObject({
      status: AssessmentStatus.ERROR,
      score: null,
      passed: null,
    });
  });

  it('rounds with the configured mode and precision', () => {
    const outcomes: Run[] = ['pass', 'wrong', 'wrong'];

    expect(grade(outcomes).grade.score).toBe(3.33);
    expect(
      grade(outcomes, { roundingMode: RoundingMode.UP, scorePrecision: 1 })
        .grade.score,
    ).toBe(3.4);
    expect(
      grade(outcomes, { roundingMode: RoundingMode.DOWN, scorePrecision: 0 })
        .grade.score,
    ).toBe(3);
  });

  it('never exposes the expected output of a hidden test', () => {
    const { evaluation, grade: result } = grade(['wrong', 'wrong']);

    expect(JSON.stringify({ evaluation, result })).not.toContain('out 1');
  });
});
