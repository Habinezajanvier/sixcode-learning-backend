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
  AssessmentStatus,
  AssessmentType,
  TestCaseResultStatus,
  TestType,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { BaseModel, ImmutableModel } from './base.models';
import { SubmissionEntity } from './submissions.models';

@Entity('assessment_profiles')
@Check(enumCheck('assessment_type', AssessmentType))
export class AssessmentProfileEntity extends BaseModel {
  @Column({ length: 255, unique: true })
  name: string;

  @Column({ name: 'assessment_type', type: 'varchar', length: 50 })
  assessmentType: AssessmentType;

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;

  @OneToMany(() => TestCaseEntity, (testCase) => testCase.assessmentProfile)
  testCases: TestCaseEntity[];
}

@Entity('test_cases')
@Index(['assessmentProfileId', 'position'])
@Check(enumCheck('test_type', TestType))
@Check('"weight" >= 0')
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

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;

  @Column({ name: 'is_hidden', default: false })
  isHidden: boolean;

  @Column({
    type: 'numeric',
    precision: 6,
    scale: 2,
    default: 1,
    transformer: decimalTransformer,
  })
  weight: number;

  @Column({ type: 'int', default: 0 })
  position: number;
}

@Entity('assessment_results')
@Check(enumCheck('status', AssessmentStatus))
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

  @Column({ name: 'assessment_profile_id', type: 'uuid' })
  @Index()
  assessmentProfileId: string;

  @ManyToOne(() => AssessmentProfileEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'assessment_profile_id' })
  assessmentProfile: AssessmentProfileEntity;

  @Column({ type: 'varchar', length: 50, default: AssessmentStatus.PENDING })
  status: AssessmentStatus;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  score: number | null;

  @Column({ name: 'total_tests', type: 'int', default: 0 })
  totalTests: number;

  @Column({ name: 'passed_tests', type: 'int', default: 0 })
  passedTests: number;

  @Column({ name: 'failed_tests', type: 'int', default: 0 })
  failedTests: number;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @OneToMany(() => TestCaseResultEntity, (result) => result.assessmentResult)
  testCaseResults: TestCaseResultEntity[];
}

@Entity('test_case_results')
@Check(enumCheck('status', TestCaseResultStatus))
export class TestCaseResultEntity extends ImmutableModel {
  @Column({ name: 'assessment_result_id', type: 'uuid' })
  @Index()
  assessmentResultId: string;

  @ManyToOne(() => AssessmentResultEntity, (result) => result.testCaseResults, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'assessment_result_id' })
  assessmentResult: AssessmentResultEntity;

  @Column({ name: 'test_case_id', type: 'uuid', nullable: true })
  @Index()
  testCaseId: string | null;

  @ManyToOne(() => TestCaseEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'test_case_id' })
  testCase: TestCaseEntity | null;

  @Column({ type: 'varchar', length: 50 })
  status: TestCaseResultStatus;

  @Column({ name: 'actual_result', type: 'jsonb', nullable: true })
  actualResult: unknown;

  @Column({ name: 'expected_result', type: 'jsonb', nullable: true })
  expectedResult: unknown;

  @Column({ type: 'text', nullable: true })
  message: string | null;
}
