import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

import { SubmissionStatus } from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { AssessmentResultEntity } from './assessment.models';
import { BaseModel } from './base.models';
import { ExecutionJobEntity } from './execution.models';
import { ExerciseEntity } from './exercises.models';

export interface SourceFile {
  path: string;
  content: string;
}

@Entity('submissions')
@Index(['learnerReference', 'exerciseId'])
@Check(enumCheck('status', SubmissionStatus))
export class SubmissionEntity extends BaseModel {
  @Column({ name: 'exercise_id', type: 'uuid' })
  @Index()
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({ name: 'source_snapshot', type: 'jsonb' })
  sourceSnapshot: SourceFile[];

  @Column({ type: 'varchar', length: 50, default: SubmissionStatus.PENDING })
  @Index()
  status: SubmissionStatus;

  @Column({ name: 'submitted_at', type: 'timestamptz', default: () => 'now()' })
  submittedAt: Date;

  @OneToMany(() => ExecutionJobEntity, (job) => job.submission)
  executionJobs: ExecutionJobEntity[];

  @OneToMany(() => AssessmentResultEntity, (result) => result.submission)
  assessmentResults: AssessmentResultEntity[];
}
