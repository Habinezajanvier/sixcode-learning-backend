import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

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
  TestType,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { BaseModel, ImmutableModel } from './base.models';
import { ExecutionJobEntity } from './execution.models';
import { SubmissionEntity } from './submissions.models';

const marks = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  transformer: decimalTransformer,
};

export interface ComparisonConfig {
  mode: ComparisonMode;
  caseSensitive: boolean;
  numericTolerance?: number;
}

export interface FunctionInvocation {
  functionName: string;
  arguments: unknown[];
}

export interface ExpectedValue {
  value: unknown;
}

export interface AssessmentRules {
  assessmentType: AssessmentType;
  gradingStrategy: GradingStrategy;
  passingPercentage: number;
  weightedTestCases: boolean;
  scorePrecision: number;
  roundingMode: RoundingMode;
  stopOnFirstFailure: boolean;
  feedbackVisibility: FeedbackVisibility;
  requiresManualReview: boolean;
  comparison: ComparisonConfig;
  timeout: number;
  configuration: Record<string, unknown>;
}

export interface AssessmentSettings extends AssessmentRules {
  maxScore: number;
}

export type AssessmentOverrides = Partial<
  Pick<
    AssessmentRules,
    | 'gradingStrategy'
    | 'passingPercentage'
    | 'stopOnFirstFailure'
    | 'feedbackVisibility'
    | 'requiresManualReview'
    | 'comparison'
    | 'timeout'
  >
>;

export interface TestCaseSnapshot {
  id: string;
  title: string;
  description: string | null;
  testType: TestType;
  input: string | null;
  expectedOutput: string | null;
  invocation: FunctionInvocation | null;
  expectedResult: ExpectedValue | null;
  comparison: ComparisonConfig | null;
  isHidden: boolean;
  weight: number;
  position: number;
  timeLimit: number | null;
  memoryLimit: number | null;
  configuration: Record<string, unknown>;
}

export interface AssessmentSnapshot {
  rules: AssessmentRules;
  testCases: TestCaseSnapshot[];
}

export interface TestExecutionSummary {
  timeMs: number | null;
  memoryKb: number | null;
  exitCode: number | null;
}

@Entity('assessment_profiles')
@Check(enumCheck('assessment_type', AssessmentType))
@Check(enumCheck('grading_strategy', GradingStrategy))
@Check(enumCheck('feedback_visibility', FeedbackVisibility))
@Check(enumCheck('rounding_mode', RoundingMode))
@Check('"passing_percentage" BETWEEN 0 AND 100')
@Check('"score_precision" BETWEEN 0 AND 2')
@Check('"timeout" > 0')
@Check('"max_test_cases" BETWEEN 1 AND 1000')
@Check(`"grading_strategy" <> 'manual' OR "requires_manual_review"`)
export class AssessmentProfileEntity extends BaseModel {
  @Column({ length: 255, unique: true })
  name: string;

  @Column({ name: 'assessment_type', type: 'varchar', length: 50 })
  assessmentType: AssessmentType;

  @Column({
    name: 'grading_strategy',
    type: 'varchar',
    length: 50,
    default: GradingStrategy.PARTIAL,
  })
  gradingStrategy: GradingStrategy;

  @Column({
    name: 'passing_percentage',
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 100,
    transformer: decimalTransformer,
  })
  passingPercentage: number;

  @Column({ name: 'weighted_test_cases', default: false })
  weightedTestCases: boolean;

  @Column({ name: 'score_precision', type: 'int', default: 2 })
  scorePrecision: number;

  @Column({
    name: 'rounding_mode',
    type: 'varchar',
    length: 50,
    default: RoundingMode.HALF_UP,
  })
  roundingMode: RoundingMode;

  @Column({ name: 'stop_on_first_failure', default: false })
  stopOnFirstFailure: boolean;

  @Column({
    name: 'feedback_visibility',
    type: 'varchar',
    length: 50,
    default: FeedbackVisibility.SUMMARY,
  })
  feedbackVisibility: FeedbackVisibility;

  @Column({ name: 'requires_manual_review', default: false })
  requiresManualReview: boolean;

  @Column({ type: 'jsonb' })
  comparison: ComparisonConfig;

  @Column({ type: 'int', default: 60000, comment: 'milliseconds' })
  timeout: number;

  @Column({ name: 'max_test_cases', type: 'int', default: 100 })
  maxTestCases: number;

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;

  @OneToMany(() => TestCaseEntity, (testCase) => testCase.assessmentProfile)
  testCases: TestCaseEntity[];
}

@Entity('test_cases')
@Index(['assessmentProfileId', 'position'])
@Check(enumCheck('test_type', TestType))
@Check('"weight" >= 0')
@Check('"time_limit" IS NULL OR "time_limit" > 0')
@Check('"memory_limit" IS NULL OR "memory_limit" > 0')
export class TestCaseEntity extends BaseModel {
  @Column({ name: 'assessment_profile_id', type: 'uuid' })
  assessmentProfileId: string;

  @ManyToOne(() => AssessmentProfileEntity, (profile) => profile.testCases, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'assessment_profile_id' })
  assessmentProfile: AssessmentProfileEntity;

  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ name: 'test_type', type: 'varchar', length: 50 })
  testType: TestType;

  @Column({ type: 'text', nullable: true })
  input: string | null;

  @Column({ name: 'expected_output', type: 'text', nullable: true })
  expectedOutput: string | null;

  @Column({ type: 'jsonb', nullable: true })
  invocation: FunctionInvocation | null;

  @Column({ name: 'expected_result', type: 'jsonb', nullable: true })
  expectedResult: ExpectedValue | null;

  @Column({ type: 'jsonb', nullable: true })
  comparison: ComparisonConfig | null;

  @Column({ name: 'is_hidden', default: false })
  isHidden: boolean;

  @Column({ name: 'is_enabled', default: true })
  isEnabled: boolean;

  @Column({ ...marks, precision: 6, default: 1 })
  weight: number;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({
    name: 'time_limit',
    type: 'int',
    nullable: true,
    comment: 'milliseconds',
  })
  timeLimit: number | null;

  @Column({
    name: 'memory_limit',
    type: 'int',
    nullable: true,
    comment: 'megabytes',
  })
  memoryLimit: number | null;

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;
}

@Entity('assessment_profile_versions')
@Index(['assessmentProfileId', 'version'], { unique: true })
@Index(['assessmentProfileId', 'checksum'])
@Check('"version" > 0')
export class AssessmentProfileVersionEntity extends ImmutableModel {
  @Column({ name: 'assessment_profile_id', type: 'uuid' })
  assessmentProfileId: string;

  @ManyToOne(() => AssessmentProfileEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assessment_profile_id' })
  assessmentProfile: AssessmentProfileEntity;

  @Column({ type: 'int' })
  version: number;

  @Column({ length: 64 })
  checksum: string;

  @Column({ type: 'jsonb' })
  snapshot: AssessmentSnapshot;
}

@Entity('assessment_results')
@Check(enumCheck('status', AssessmentStatus))
@Check(enumCheck('grading_strategy', GradingStrategy))
@Check(enumCheck('failure_reason', AssessmentFailureReason))
@Check('"max_score" > 0')
@Check('"score" IS NULL OR "score" BETWEEN 0 AND "max_score"')
@Check('"percentage" IS NULL OR "percentage" BETWEEN 0 AND 100')
export class AssessmentResultEntity extends ImmutableModel {
  @Column({ name: 'submission_id', type: 'uuid' })
  @Index()
  submissionId: string;

  @ManyToOne(
    () => SubmissionEntity,
    (submission) => submission.assessmentResults,
    { onDelete: 'CASCADE' },
  )
  @JoinColumn({ name: 'submission_id' })
  submission: SubmissionEntity;

  @Column({ name: 'assessment_profile_version_id', type: 'uuid' })
  @Index()
  assessmentProfileVersionId: string;

  @ManyToOne(() => AssessmentProfileVersionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assessment_profile_version_id' })
  assessmentProfileVersion: AssessmentProfileVersionEntity;

  @Column({ name: 'execution_job_id', type: 'uuid', nullable: true })
  @Index()
  executionJobId: string | null;

  @ManyToOne(() => ExecutionJobEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'execution_job_id' })
  executionJob: ExecutionJobEntity | null;

  @Column({ type: 'varchar', length: 50, default: AssessmentStatus.PENDING })
  status: AssessmentStatus;

  @Column({ name: 'grading_strategy', type: 'varchar', length: 50 })
  gradingStrategy: GradingStrategy;

  @Column({ ...marks, nullable: true })
  score: number | null;

  @Column({ ...marks, name: 'max_score' })
  maxScore: number;

  @Column({ ...marks, precision: 5, nullable: true })
  percentage: number | null;

  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  @Column({ name: 'total_tests', type: 'int', default: 0 })
  totalTests: number;

  @Column({ name: 'passed_tests', type: 'int', default: 0 })
  passedTests: number;

  @Column({ name: 'failed_tests', type: 'int', default: 0 })
  failedTests: number;

  @Column({ name: 'skipped_tests', type: 'int', default: 0 })
  skippedTests: number;

  @Column({ name: 'errored_tests', type: 'int', default: 0 })
  erroredTests: number;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  failureReason: AssessmentFailureReason | null;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @OneToMany(() => TestCaseResultEntity, (result) => result.assessmentResult)
  testCaseResults: TestCaseResultEntity[];
}

@Entity('test_case_results')
@Index(['assessmentResultId', 'testCaseId'], { unique: true })
@Check(enumCheck('status', TestCaseResultStatus))
@Check(enumCheck('failure_reason', TestFailureReason))
@Check('"marks_awarded" BETWEEN 0 AND "max_marks"')
export class TestCaseResultEntity extends ImmutableModel {
  @Column({ name: 'assessment_result_id', type: 'uuid' })
  assessmentResultId: string;

  @ManyToOne(() => AssessmentResultEntity, (result) => result.testCaseResults, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'assessment_result_id' })
  assessmentResult: AssessmentResultEntity;

  @Column({ name: 'test_case_id', type: 'uuid' })
  @Index()
  testCaseId: string;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'varchar', length: 50 })
  status: TestCaseResultStatus;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  failureReason: TestFailureReason | null;

  @Column({ ...marks, name: 'marks_awarded', default: 0 })
  marksAwarded: number;

  @Column({ ...marks, name: 'max_marks' })
  maxMarks: number;

  @Column({ name: 'is_hidden' })
  isHidden: boolean;

  @Column({ name: 'actual_result', type: 'jsonb', nullable: true })
  actualResult: unknown;

  @Column({ type: 'jsonb', nullable: true })
  execution: TestExecutionSummary | null;

  @Column({ type: 'text', nullable: true })
  message: string | null;
}
