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
  SubmissionContext,
  SubmissionFailureReason,
  SubmissionStatus,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import type { AssessmentSettings } from './assessment.models';
import {
  AssessmentProfileVersionEntity,
  AssessmentResultEntity,
} from './assessment.models';
import { BaseModel } from './base.models';
import type { ExecutionSettings } from './execution.models';
import { ExecutionJobEntity, ExecutionProfileEntity } from './execution.models';
import { ExerciseEntity } from './exercises.models';

const score = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  nullable: true,
  transformer: decimalTransformer,
};

export interface SourceFile {
  path: string;
  content: string;
}

@Entity('submissions')
@Index(['learnerReference', 'exerciseId', 'attemptNumber'], { unique: true })
@Index(['learnerReference', 'idempotencyKey'], {
  unique: true,
  where: '"idempotency_key" IS NOT NULL',
})
@Check(enumCheck('status', SubmissionStatus))
@Check(enumCheck('context', SubmissionContext))
@Check(enumCheck('failure_reason', SubmissionFailureReason))
@Check('"attempt_number" > 0')
@Check('"max_score" IS NULL OR "max_score" > 0')
@Check('"score" IS NULL OR "score" BETWEEN 0 AND "max_score"')
export class SubmissionEntity extends BaseModel {
  @Column({ name: 'exercise_id', type: 'uuid' })
  @Index()
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({ type: 'varchar', length: 50, default: SubmissionContext.PRACTICE })
  context: SubmissionContext;

  @Column({ name: 'attempt_number', type: 'int' })
  attemptNumber: number;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  idempotencyKey: string | null;

  @Column({ name: 'source_snapshot', type: 'jsonb' })
  sourceSnapshot: SourceFile[];

  @Column({ name: 'execution_profile_id', type: 'uuid', nullable: true })
  @Index()
  executionProfileId: string | null;

  @ManyToOne(() => ExecutionProfileEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'execution_profile_id' })
  executionProfile: ExecutionProfileEntity | null;

  @Column({ name: 'execution_settings', type: 'jsonb', nullable: true })
  executionSettings: ExecutionSettings | null;

  @Column({
    name: 'assessment_profile_version_id',
    type: 'uuid',
    nullable: true,
  })
  @Index()
  assessmentProfileVersionId: string | null;

  @ManyToOne(() => AssessmentProfileVersionEntity, {
    nullable: true,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'assessment_profile_version_id' })
  assessmentProfileVersion: AssessmentProfileVersionEntity | null;

  @Column({ name: 'assessment_settings', type: 'jsonb', nullable: true })
  assessmentSettings: AssessmentSettings | null;

  @Column({ type: 'varchar', length: 50, default: SubmissionStatus.PENDING })
  @Index()
  status: SubmissionStatus;

  @Column({ ...score })
  score: number | null;

  @Column({ ...score, name: 'max_score' })
  maxScore: number | null;

  @Column({ type: 'boolean', nullable: true })
  passed: boolean | null;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  failureReason: SubmissionFailureReason | null;

  @Column({
    name: 'current_assessment_result_id',
    type: 'uuid',
    nullable: true,
  })
  currentAssessmentResultId: string | null;

  @ManyToOne(() => AssessmentResultEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'current_assessment_result_id' })
  currentAssessmentResult: AssessmentResultEntity | null;

  @Column({ name: 'submitted_at', type: 'timestamptz', default: () => 'now()' })
  submittedAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @OneToMany(() => ExecutionJobEntity, (job) => job.submission)
  executionJobs: ExecutionJobEntity[];

  @OneToMany(() => AssessmentResultEntity, (result) => result.submission)
  assessmentResults: AssessmentResultEntity[];
}
