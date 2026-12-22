import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  OneToOne,
} from 'typeorm';

import {
  ContestEventType,
  ContestParticipantStatus,
  ContestStatus,
  ContestSubmissionStatus,
  ContestVisibility,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { BaseModel, ImmutableModel } from './base.models';
import { ExerciseEntity } from './exercises.models';
import { SubmissionEntity } from './submissions.models';

const score = {
  type: 'numeric' as const,
  precision: 10,
  scale: 2,
  transformer: decimalTransformer,
};

@Entity('contests')
@Check(enumCheck('status', ContestStatus))
@Check(enumCheck('visibility', ContestVisibility))
@Check('"end_at" > "start_at"')
export class ContestEntity extends BaseModel {
  @Column({ length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({ name: 'start_at', type: 'timestamptz' })
  @Index()
  startAt: Date;

  @Column({ name: 'end_at', type: 'timestamptz' })
  endAt: Date;

  @Column({
    name: 'registration_start_at',
    type: 'timestamptz',
    nullable: true,
  })
  registrationStartAt: Date | null;

  @Column({ name: 'registration_end_at', type: 'timestamptz', nullable: true })
  registrationEndAt: Date | null;

  @Column({ type: 'varchar', length: 50, default: ContestStatus.DRAFT })
  @Index()
  status: ContestStatus;

  @Column({ type: 'varchar', length: 50, default: ContestVisibility.PUBLIC })
  visibility: ContestVisibility;

  @Column({ name: 'max_participants', type: 'int', nullable: true })
  maxParticipants: number | null;

  @Column({ name: 'scoring_configuration', type: 'jsonb', default: {} })
  scoringConfiguration: Record<string, unknown>;

  @Column({ name: 'ranking_configuration', type: 'jsonb', default: {} })
  rankingConfiguration: Record<string, unknown>;

  @OneToMany(() => ContestExerciseEntity, (exercise) => exercise.contest)
  exercises: ContestExerciseEntity[];
}

@Entity('contest_exercises')
@Index(['contestId', 'exerciseId'], { unique: true })
export class ContestExerciseEntity extends BaseModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  contestId: string;

  @ManyToOne(() => ContestEntity, (contest) => contest.exercises, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'exercise_id', type: 'uuid' })
  @Index()
  exerciseId: string;

  @ManyToOne(() => ExerciseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'exercise_id' })
  exercise: ExerciseEntity;

  @Column({
    name: 'exercise_version',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  exerciseVersion: string | null;

  @Column({
    name: 'assessment_profile_version',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  assessmentProfileVersion: string | null;

  @Column({ ...score, name: 'maximum_score', default: 100 })
  maximumScore: number;

  @Column({ type: 'int', default: 0 })
  position: number;

  @Column({ ...score, name: 'scoring_weight', precision: 6, default: 1 })
  scoringWeight: number;

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;
}

@Entity('contest_participants')
@Index(['contestId', 'learnerReference'], { unique: true })
@Check(enumCheck('status', ContestParticipantStatus))
export class ContestParticipantEntity extends BaseModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  contestId: string;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({
    type: 'varchar',
    length: 50,
    default: ContestParticipantStatus.REGISTERED,
  })
  status: ContestParticipantStatus;

  @Column({
    name: 'registered_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  registeredAt: Date;

  @Column({ name: 'joined_at', type: 'timestamptz', nullable: true })
  joinedAt: Date | null;

  @Column({ ...score, name: 'final_score', nullable: true })
  finalScore: number | null;

  @Column({ name: 'final_rank', type: 'int', nullable: true })
  finalRank: number | null;
}

@Entity('contest_submissions')
@Index(['contestParticipantId', 'contestExerciseId'])
@Check(enumCheck('status', ContestSubmissionStatus))
export class ContestSubmissionEntity extends ImmutableModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  @Index()
  contestId: string;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'contest_exercise_id', type: 'uuid' })
  contestExerciseId: string;

  @ManyToOne(() => ContestExerciseEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_exercise_id' })
  contestExercise: ContestExerciseEntity;

  @Column({ name: 'contest_participant_id', type: 'uuid' })
  contestParticipantId: string;

  @ManyToOne(() => ContestParticipantEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_participant_id' })
  contestParticipant: ContestParticipantEntity;

  @Column({ name: 'submission_id', type: 'uuid', unique: true })
  submissionId: string;

  @OneToOne(() => SubmissionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'submission_id' })
  submission: SubmissionEntity;

  @Column({ name: 'submitted_at', type: 'timestamptz', default: () => 'now()' })
  submittedAt: Date;

  @Column({
    type: 'varchar',
    length: 50,
    default: ContestSubmissionStatus.PENDING,
  })
  status: ContestSubmissionStatus;
}

@Entity('contest_exercise_scores')
@Index(['contestParticipantId', 'contestExerciseId'], { unique: true })
export class ContestExerciseScoreEntity extends BaseModel {
  @Column({ name: 'contest_participant_id', type: 'uuid' })
  contestParticipantId: string;

  @ManyToOne(() => ContestParticipantEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_participant_id' })
  contestParticipant: ContestParticipantEntity;

  @Column({ name: 'contest_exercise_id', type: 'uuid' })
  @Index()
  contestExerciseId: string;

  @ManyToOne(() => ContestExerciseEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_exercise_id' })
  contestExercise: ContestExerciseEntity;

  @Column({ name: 'best_submission_id', type: 'uuid', nullable: true })
  bestSubmissionId: string | null;

  @ManyToOne(() => SubmissionEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'best_submission_id' })
  bestSubmission: SubmissionEntity | null;

  @Column({ ...score, default: 0 })
  score: number;
}

@Entity('contest_results')
@Index(['contestId', 'rank'])
export class ContestResultEntity extends BaseModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  contestId: string;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'contest_participant_id', type: 'uuid', unique: true })
  contestParticipantId: string;

  @OneToOne(() => ContestParticipantEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_participant_id' })
  contestParticipant: ContestParticipantEntity;

  @Column({ ...score, name: 'total_score', default: 0 })
  totalScore: number;

  @Column({ type: 'int', nullable: true })
  rank: number | null;

  @Column({ name: 'exercises_completed', type: 'int', default: 0 })
  exercisesCompleted: number;

  @Column({ name: 'total_submissions', type: 'int', default: 0 })
  totalSubmissions: number;

  @Column({ ...score, default: 0 })
  penalty: number;

  @Column({ name: 'finalized_at', type: 'timestamptz', nullable: true })
  finalizedAt: Date | null;
}

@Entity('contest_events')
@Index(['contestId', 'createdAt'])
@Check(enumCheck('event_type', ContestEventType))
export class ContestEventEntity extends ImmutableModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  contestId: string;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'event_type', type: 'varchar', length: 50 })
  eventType: ContestEventType;

  @Column({ name: 'event_data', type: 'jsonb', default: {} })
  eventData: Record<string, unknown>;
}
