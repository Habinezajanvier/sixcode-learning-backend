import {
  AssessmentType,
  ComparisonMode,
  FeedbackVisibility,
  GradingStrategy,
  RoundingMode,
  TestType,
} from '@/common/constants.common';
import {
  AssessmentProfileEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import {
  assessmentRulesErrors,
  buildAssessmentSnapshot,
  profileRules,
  resolveAssessmentSettings,
  snapshotChecksum,
  testCaseErrors,
  weightErrors,
} from './assessment-rules';

const text = { mode: ComparisonMode.TRIMMED, caseSensitive: true };
const structural = { mode: ComparisonMode.STRUCTURAL, caseSensitive: true };

const profile = (overrides: Partial<AssessmentProfileEntity> = {}) =>
  Object.assign(new AssessmentProfileEntity(), {
    id: 'profile',
    name: 'Output',
    assessmentType: AssessmentType.OUTPUT_MATCH,
    gradingStrategy: GradingStrategy.PARTIAL,
    passingPercentage: 60,
    weightedTestCases: false,
    scorePrecision: 2,
    roundingMode: RoundingMode.HALF_UP,
    stopOnFirstFailure: false,
    feedbackVisibility: FeedbackVisibility.SUMMARY,
    requiresManualReview: false,
    comparison: text,
    timeout: 60000,
    configuration: {},
    ...overrides,
  });

const testCase = (overrides: Partial<TestCaseEntity> = {}) =>
  Object.assign(new TestCaseEntity(), {
    id: 'test',
    assessmentProfileId: 'profile',
    title: 'Test',
    description: null,
    testType: TestType.OUTPUT,
    input: '1 2',
    expectedOutput: '3',
    invocation: null,
    expectedResult: null,
    comparison: null,
    isHidden: false,
    isEnabled: true,
    weight: 1,
    position: 0,
    timeLimit: null,
    memoryLimit: null,
    configuration: {},
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  });

describe('assessmentRulesErrors', () => {
  it('accepts valid output rules', () => {
    expect(assessmentRulesErrors(profileRules(profile()))).toEqual([]);
  });

  it('requires manual review for manual grading', () => {
    expect(
      assessmentRulesErrors(
        profileRules(profile({ gradingStrategy: GradingStrategy.MANUAL })),
      ),
    ).toEqual(['Manual grading requires manual review']);
  });

  it('requires structural comparison for function assessments', () => {
    expect(
      assessmentRulesErrors(
        profileRules(profile({ assessmentType: AssessmentType.FUNCTION })),
      ),
    ).toEqual(['comparison must be structural for function assessments']);
  });

  it('requires text comparison for output assessments', () => {
    expect(
      assessmentRulesErrors(profileRules(profile({ comparison: structural }))),
    ).toEqual(['comparison must compare text for output assessments']);
  });

  it('only allows a numeric tolerance with structural comparison', () => {
    expect(
      assessmentRulesErrors(
        profileRules(
          profile({ comparison: { ...text, numericTolerance: 0.01 } }),
        ),
      ),
    ).toEqual(['comparison.numericTolerance needs the structural mode']);
  });

  it.each([AssessmentType.STATIC_ANALYSIS, AssessmentType.CUSTOM])(
    'needs manual grading for %s assessments, which have no evaluator yet',
    (assessmentType) => {
      expect(
        assessmentRulesErrors(profileRules(profile({ assessmentType }))),
      ).toEqual([
        `${assessmentType} assessments have no automated evaluator yet, so they need manual grading`,
      ]);
      expect(
        assessmentRulesErrors(
          profileRules(
            profile({
              assessmentType,
              gradingStrategy: GradingStrategy.MANUAL,
              requiresManualReview: true,
            }),
          ),
        ),
      ).toEqual([]);
    },
  );
});

describe('testCaseErrors', () => {
  it.each([
    [AssessmentType.OUTPUT_MATCH, TestType.UNIT, 'output'],
    [AssessmentType.TEST_SUITE, TestType.INTEGRATION, 'output'],
    [AssessmentType.STATIC_ANALYSIS, TestType.OUTPUT, 'static'],
  ])(
    'refuses a test type that %s assessments do not run',
    (assessmentType, testType, expected) => {
      expect(testCaseErrors(testCase({ testType }), assessmentType)).toContain(
        `testType must be ${expected} for ${assessmentType} assessments`,
      );
    },
  );

  it('refuses an output test case in a function assessment', () => {
    expect(
      testCaseErrors(
        testCase({
          input: null,
          expectedOutput: null,
          invocation: { functionName: 'add', arguments: [1, 2] },
          expectedResult: { value: 3 },
        }),
        AssessmentType.FUNCTION,
      ),
    ).toEqual(['testType must be unit for function assessments']);
  });

  it('accepts any test type in a custom assessment', () => {
    expect(
      testCaseErrors(
        testCase({ testType: TestType.INTEGRATION }),
        AssessmentType.CUSTOM,
      ),
    ).toEqual([]);
  });

  it('accepts an output test case, including an empty expected output', () => {
    expect(testCaseErrors(testCase(), AssessmentType.OUTPUT_MATCH)).toEqual([]);
    expect(
      testCaseErrors(
        testCase({ expectedOutput: '' }),
        AssessmentType.TEST_SUITE,
      ),
    ).toEqual([]);
  });

  it('requires an expected output for output assessments', () => {
    expect(
      testCaseErrors(
        testCase({ expectedOutput: null }),
        AssessmentType.OUTPUT_MATCH,
      ),
    ).toEqual(['expectedOutput is required for output assessments']);
  });

  it('rejects function fields on output assessments', () => {
    expect(
      testCaseErrors(
        testCase({ invocation: { functionName: 'sum', arguments: [] } }),
        AssessmentType.OUTPUT_MATCH,
      ),
    ).toEqual([
      'invocation and expectedResult are only used by function assessments',
    ]);
  });

  it('accepts a function test case whose expected value is null', () => {
    expect(
      testCaseErrors(
        testCase({
          testType: TestType.UNIT,
          input: null,
          expectedOutput: null,
          invocation: { functionName: 'find', arguments: [[1, 2], 5] },
          expectedResult: { value: null },
        }),
        AssessmentType.FUNCTION,
      ),
    ).toEqual([]);
  });

  it('requires an invocation and an expected value for function assessments', () => {
    expect(
      testCaseErrors(
        testCase({
          testType: TestType.UNIT,
          invocation: null,
          expectedResult: null,
        }),
        AssessmentType.FUNCTION,
      ),
    ).toEqual([
      'invocation is required for function assessments',
      'expectedResult.value is required for function assessments',
      'input is not used by function assessments',
      'expectedOutput is not used by function assessments',
    ]);
  });

  it('checks a comparison override against the assessment type', () => {
    expect(
      testCaseErrors(
        testCase({ comparison: structural }),
        AssessmentType.OUTPUT_MATCH,
      ),
    ).toEqual([
      'test case comparison must compare text for output assessments',
    ]);
  });

  it('leaves custom and static analysis test cases to their strategy', () => {
    const bare = testCase({
      testType: TestType.STATIC,
      input: null,
      expectedOutput: null,
    });

    expect(testCaseErrors(bare, AssessmentType.CUSTOM)).toEqual([]);
    expect(testCaseErrors(bare, AssessmentType.STATIC_ANALYSIS)).toEqual([]);
  });
});

describe('resolveAssessmentSettings', () => {
  it('applies exercise overrides and the exercise maximum score', () => {
    const settings = resolveAssessmentSettings(
      profileRules(profile()),
      {
        gradingStrategy: GradingStrategy.BINARY,
        passingPercentage: undefined,
        comparison: { mode: ComparisonMode.EXACT, caseSensitive: false },
      },
      25,
    );

    expect(settings).toMatchObject({
      gradingStrategy: GradingStrategy.BINARY,
      passingPercentage: 60,
      comparison: { mode: ComparisonMode.EXACT, caseSensitive: false },
      maxScore: 25,
    });
  });

  it('does not share state with the profile rules', () => {
    const rules = profileRules(profile());
    const settings = resolveAssessmentSettings(rules, {}, 10);

    settings.comparison.caseSensitive = false;

    expect(rules.comparison.caseSensitive).toBe(true);
  });
});

describe('buildAssessmentSnapshot', () => {
  const tests = [
    testCase({ id: 'b', position: 1 }),
    testCase({ id: 'disabled', position: 0, isEnabled: false }),
    testCase({ id: 'a', position: 1 }),
    testCase({ id: 'first', position: 0, isHidden: true }),
  ];

  it('keeps enabled test cases in execution order', () => {
    const snapshot = buildAssessmentSnapshot(profile(), tests);

    expect(snapshot.testCases.map((test) => test.id)).toEqual([
      'first',
      'a',
      'b',
    ]);
    expect(snapshot.testCases[0].isHidden).toBe(true);
    expect(snapshot.rules).toMatchObject({
      assessmentType: AssessmentType.OUTPUT_MATCH,
      scorePrecision: 2,
      roundingMode: RoundingMode.HALF_UP,
    });
  });

  it('gives the same checksum regardless of load order', () => {
    expect(snapshotChecksum(buildAssessmentSnapshot(profile(), tests))).toBe(
      snapshotChecksum(
        buildAssessmentSnapshot(profile(), [...tests].reverse()),
      ),
    );
  });

  it('changes the checksum when a graded field changes', () => {
    const before = snapshotChecksum(buildAssessmentSnapshot(profile(), tests));
    const after = snapshotChecksum(
      buildAssessmentSnapshot(profile(), [
        ...tests.slice(0, 3),
        testCase({ id: 'first', position: 0, isHidden: true, weight: 2 }),
      ]),
    );

    expect(after).not.toBe(before);
  });

  it('ignores changes to disabled test cases', () => {
    const before = snapshotChecksum(buildAssessmentSnapshot(profile(), tests));
    const after = snapshotChecksum(
      buildAssessmentSnapshot(profile(), [
        ...tests.filter((test) => test.id !== 'disabled'),
        testCase({ id: 'disabled', isEnabled: false, expectedOutput: 'x' }),
      ]),
    );

    expect(after).toBe(before);
  });
});

describe('weightErrors', () => {
  const test = (weight: number, isEnabled = true) => ({ weight, isEnabled });
  const message =
    'A weighted profile needs at least one enabled test case with a positive weight';

  it('needs a positive weight among the enabled test cases', () => {
    expect(weightErrors(true, [test(0), test(0)])).toEqual([message]);
    expect(weightErrors(true, [test(0), test(3, false)])).toEqual([message]);
    expect(weightErrors(true, [test(0), test(0.5)])).toEqual([]);
  });

  it('ignores weights when the profile is not weighted', () => {
    expect(weightErrors(false, [test(0)])).toEqual([]);
  });

  it('accepts a profile without enabled test cases yet', () => {
    expect(weightErrors(true, [])).toEqual([]);
    expect(weightErrors(true, [test(0, false)])).toEqual([]);
  });
});
