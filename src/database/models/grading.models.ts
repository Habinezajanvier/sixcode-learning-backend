import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import { ReviewStatus } from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { AssessmentResultEntity } from './assessment.models';
import { BaseModel, ImmutableModel } from './base.models';
import { SubmissionEntity } from './submissions.models';

const score = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  transformer: decimalTransformer,
};

@Entity('manual_reviews')
@Index(['assessmentResultId'], {
  unique: true,
  where: `"status" <> 'cancelled'`,
})
@Index(['status', 'createdAt'])
@Check(enumCheck('status', ReviewStatus))
@Check('"max_score" > 0')
@Check('"awarded_score" IS NULL OR "awarded_score" BETWEEN 0 AND "max_score"')
@Check(
  `"status" <> 'completed' OR ("awarded_score" IS NOT NULL AND "reviewer_reference" IS NOT NULL AND "reviewed_at" IS NOT NULL)`,
)
export class ManualReviewEntity extends BaseModel {
  @Column({ name: 'submission_id', type: 'uuid' })
  @Index()
  submissionId: string;

  @ManyToOne(() => SubmissionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: SubmissionEntity;

  @Column({ name: 'assessment_result_id', type: 'uuid' })
  assessmentResultId: string;

  @ManyToOne(() => AssessmentResultEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assessment_result_id' })
  assessmentResult: AssessmentResultEntity;

  @Column({ type: 'varchar', length: 50, default: ReviewStatus.PENDING })
  status: ReviewStatus;

  @Column({
    name: 'reviewer_reference',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  @Index()
  reviewerReference: string | null;

  @Column({ ...score, name: 'awarded_score', nullable: true })
  awardedScore: number | null;

  @Column({ ...score, name: 'max_score' })
  maxScore: number;

  @Column({ type: 'text', nullable: true })
  comments: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;
}

@Entity('score_adjustments')
@Index(['submissionId', 'createdAt'])
@Check('"max_score" > 0')
@Check('"previous_score" IS NULL OR "previous_score" BETWEEN 0 AND "max_score"')
@Check('"new_score" BETWEEN 0 AND "max_score"')
@Check(`length(trim("reason")) > 0`)
export class ScoreAdjustmentEntity extends ImmutableModel {
  @Column({ name: 'submission_id', type: 'uuid' })
  submissionId: string;

  @ManyToOne(() => SubmissionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: SubmissionEntity;

  @Column({ name: 'assessment_result_id', type: 'uuid', nullable: true })
  @Index()
  assessmentResultId: string | null;

  @ManyToOne(() => AssessmentResultEntity, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'assessment_result_id' })
  assessmentResult: AssessmentResultEntity | null;

  @Column({ ...score, name: 'previous_score', nullable: true })
  previousScore: number | null;

  @Column({ ...score, name: 'new_score' })
  newScore: number;

  @Column({ ...score, name: 'max_score' })
  maxScore: number;

  @Column({ type: 'text' })
  reason: string;

  @Column({ name: 'adjusted_by', length: 255 })
  adjustedBy: string;
}
