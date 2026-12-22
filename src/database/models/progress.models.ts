import { Check, Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';

import {
  EnrollmentStatus,
  ExerciseProgressStatus,
  LessonProgressStatus,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { BaseModel } from './base.models';
import { ExerciseEntity } from './exercises.models';
import { LearningPathEntity } from './learning-paths.models';
import { LessonEntity } from './lessons.models';
import { SubmissionEntity } from './submissions.models';

@Entity('enrollments')
@Index(['learnerReference', 'learningPathId'], { unique: true })
@Check(enumCheck('status', EnrollmentStatus))
export class EnrollmentEntity extends BaseModel {
  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({ name: 'learning_path_id', type: 'uuid' })
  @Index()
  learningPathId: string;

  @ManyToOne(() => LearningPathEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'learning_path_id' })
  learningPath: LearningPathEntity;

  @Column({ type: 'varchar', length: 50, default: EnrollmentStatus.ACTIVE })
  status: EnrollmentStatus;

  @Column({ name: 'enrolled_at', type: 'timestamptz', default: () => 'now()' })
  enrolledAt: Date;

  @Column({ name: 'last_activity_at', type: 'timestamptz', nullable: true })
  lastActivityAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}

@Entity('lesson_progress')
@Index(['learnerReference', 'lessonId'], { unique: true })
@Check(enumCheck('status', LessonProgressStatus))
export class LessonProgressEntity extends BaseModel {
  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({ name: 'lesson_id', type: 'uuid' })
  @Index()
  lessonId: string;

  @ManyToOne(() => LessonEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lesson_id' })
  lesson: LessonEntity;

  @Column({
    type: 'varchar',
    length: 50,
    default: LessonProgressStatus.IN_PROGRESS,
  })
  status: LessonProgressStatus;

  @Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' })
  startedAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({
    name: 'last_accessed_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  lastAccessedAt: Date;
}

@Entity('exercise_progress')
@Index(['learnerReference', 'exerciseId'], { unique: true })
@Check(enumCheck('status', ExerciseProgressStatus))
export class ExerciseProgressEntity extends BaseModel {
  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({ name: 'exercise_id', type: 'uuid' })
  @Index()
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({
    type: 'varchar',
    length: 50,
    default: ExerciseProgressStatus.ATTEMPTED,
  })
  status: ExerciseProgressStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({
    name: 'best_score',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  bestScore: number | null;

  @Column({ name: 'best_submission_id', type: 'uuid', nullable: true })
  bestSubmissionId: string | null;

  @ManyToOne(() => SubmissionEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'best_submission_id' })
  bestSubmission: SubmissionEntity | null;

  @Column({ name: 'last_attempted_at', type: 'timestamptz', nullable: true })
  lastAttemptedAt: Date | null;

  @Column({ name: 'passed_at', type: 'timestamptz', nullable: true })
  passedAt: Date | null;
}
