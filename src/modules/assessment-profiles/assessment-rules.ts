import {
  AssessmentType,
  ComparisonMode,
  GradingStrategy,
  TestType,
} from '@/common/constants.common';
import {
  AssessmentOverrides,
  AssessmentProfileEntity,
  AssessmentRules,
  AssessmentSettings,
  AssessmentSnapshot,
  ComparisonConfig,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import { sha256 } from '@/utils/canonical-json';

const TEXT_OUTPUT_TYPES = [
  AssessmentType.OUTPUT_MATCH,
  AssessmentType.TEST_SUITE,
];
const AUTOMATED_TYPES = [...TEXT_OUTPUT_TYPES, AssessmentType.FUNCTION];
const TEST_TYPES: Partial<Record<AssessmentType, TestType[]>> = {
  [AssessmentType.OUTPUT_MATCH]: [TestType.OUTPUT],
  [AssessmentType.TEST_SUITE]: [TestType.OUTPUT],
  [AssessmentType.FUNCTION]: [TestType.UNIT],
  [AssessmentType.STATIC_ANALYSIS]: [TestType.STATIC],
};

type TestCaseFields = Pick<
  TestCaseEntity,
  | 'testType'
  | 'input'
  | 'expectedOutput'
  | 'invocation'
  | 'expectedResult'
  | 'comparison'
>;

export function isAutomatedAssessment(assessmentType: AssessmentType) {
  return AUTOMATED_TYPES.includes(assessmentType);
}

export function comparisonErrors(
  assessmentType: AssessmentType,
  comparison: ComparisonConfig,
  label = 'comparison',
): string[] {
  const errors: string[] = [];
  const structural = comparison.mode === ComparisonMode.STRUCTURAL;

  if (assessmentType === AssessmentType.FUNCTION && !structural) {
    errors.push(`${label} must be structural for function assessments`);
  }
  if (TEXT_OUTPUT_TYPES.includes(assessmentType) && structural) {
    errors.push(`${label} must compare text for output assessments`);
  }
  if (comparison.numericTolerance !== undefined && !structural) {
    errors.push(`${label}.numericTolerance needs the structural mode`);
  }

  return errors;
}

export function assessmentRulesErrors(rules: AssessmentRules): string[] {
  const errors = comparisonErrors(rules.assessmentType, rules.comparison);

  if (
    rules.gradingStrategy === GradingStrategy.MANUAL &&
    !rules.requiresManualReview
  ) {
    errors.push('Manual grading requires manual review');
  }
  if (
    !isAutomatedAssessment(rules.assessmentType) &&
    rules.gradingStrategy !== GradingStrategy.MANUAL
  ) {
    errors.push(
      `${rules.assessmentType} assessments have no automated evaluator yet, so they need manual grading`,
    );
  }

  return errors;
}

export function testCaseErrors(
  testCase: TestCaseFields,
  assessmentType: AssessmentType,
): string[] {
  const errors: string[] = [];
  const testTypes = TEST_TYPES[assessmentType];

  if (testTypes && !testTypes.includes(testCase.testType)) {
    errors.push(
      `testType must be ${testTypes.join(' or ')} for ${assessmentType} assessments`,
    );
  }

  if (TEXT_OUTPUT_TYPES.includes(assessmentType)) {
    if (
      testCase.expectedOutput === null ||
      testCase.expectedOutput === undefined
    ) {
      errors.push('expectedOutput is required for output assessments');
    }
    if (testCase.invocation || testCase.expectedResult) {
      errors.push(
        'invocation and expectedResult are only used by function assessments',
      );
    }
  }

  if (assessmentType === AssessmentType.FUNCTION) {
    if (!testCase.invocation) {
      errors.push('invocation is required for function assessments');
    }
    if (testCase.expectedResult?.value === undefined) {
      errors.push('expectedResult.value is required for function assessments');
    }
    if (testCase.input !== null && testCase.input !== undefined) {
      errors.push('input is not used by function assessments');
    }
    if (
      testCase.expectedOutput !== null &&
      testCase.expectedOutput !== undefined
    ) {
      errors.push('expectedOutput is not used by function assessments');
    }
  }

  if (testCase.comparison) {
    errors.push(
      ...comparisonErrors(
        assessmentType,
        testCase.comparison,
        'test case comparison',
      ),
    );
  }

  return errors;
}

export function weightErrors(
  weightedTestCases: boolean,
  testCases: Pick<TestCaseEntity, 'isEnabled' | 'weight'>[],
): string[] {
  const enabled = testCases.filter((testCase) => testCase.isEnabled);

  if (
    weightedTestCases &&
    enabled.length &&
    enabled.every((testCase) => Number(testCase.weight) <= 0)
  ) {
    return [
      'A weighted profile needs at least one enabled test case with a positive weight',
    ];
  }

  return [];
}

export function profileRules(
  profile: AssessmentProfileEntity,
): AssessmentRules {
  return {
    assessmentType: profile.assessmentType,
    gradingStrategy: profile.gradingStrategy,
    passingPercentage: profile.passingPercentage,
    weightedTestCases: profile.weightedTestCases,
    scorePrecision: profile.scorePrecision,
    roundingMode: profile.roundingMode,
    stopOnFirstFailure: profile.stopOnFirstFailure,
    feedbackVisibility: profile.feedbackVisibility,
    requiresManualReview: profile.requiresManualReview,
    comparison: profile.comparison,
    timeout: profile.timeout,
    configuration: profile.configuration,
  };
}

export function resolveAssessmentRules(
  rules: AssessmentRules,
  overrides: AssessmentOverrides,
): AssessmentRules {
  const defined = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  );

  return structuredClone({ ...rules, ...defined });
}

export function resolveAssessmentSettings(
  rules: AssessmentRules,
  overrides: AssessmentOverrides,
  maxScore: number,
): AssessmentSettings {
  return { ...resolveAssessmentRules(rules, overrides), maxScore };
}

export function buildAssessmentSnapshot(
  profile: AssessmentProfileEntity,
  testCases: TestCaseEntity[],
): AssessmentSnapshot {
  const enabled = testCases
    .filter((testCase) => testCase.isEnabled)
    .sort(
      (a, b) =>
        a.position - b.position ||
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    );

  return structuredClone({
    rules: profileRules(profile),
    testCases: enabled.map((testCase) => ({
      id: testCase.id,
      title: testCase.title,
      description: testCase.description,
      testType: testCase.testType,
      input: testCase.input,
      expectedOutput: testCase.expectedOutput,
      invocation: testCase.invocation,
      expectedResult: testCase.expectedResult,
      comparison: testCase.comparison,
      isHidden: testCase.isHidden,
      weight: testCase.weight,
      position: testCase.position,
      timeLimit: testCase.timeLimit,
      memoryLimit: testCase.memoryLimit,
      configuration: testCase.configuration,
    })),
  });
}

export function snapshotChecksum(snapshot: AssessmentSnapshot): string {
  return sha256(snapshot);
}
