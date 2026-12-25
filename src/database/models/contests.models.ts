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
  ContestScoringStrategy,
  ContestStatus,
  ContestSubmissionStatus,
  ContestVisibility,
  LateSubmissionPolicy,
  LeaderboardVisibility,
} from '../../common/constants.common';
import { decimalTransformer } from '../../utils/column-transformers';
import { enumCheck } from '../../utils/enum';
import { AssessmentProfileVersionEntity } from './assessment.models';
import { BaseModel, ImmutableModel } from './base.models';
import { ExerciseEntity } from './exercises.models';
import { LearningPathEntity } from './learning-paths.models';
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
@Check(enumCheck('late_submission_policy', LateSubmissionPolicy))
@Check(enumCheck('leaderboard_visibility', LeaderboardVisibility))
@Check(enumCheck('scoring_strategy', ContestScoringStrategy))
@Check('"end_at" > "start_at"')
@Check('"max_participants" IS NULL OR "max_participants" > 0')
@Check('"submission_limit" IS NULL OR "submission_limit" > 0')
@Check(`"visibility" = 'public' OR "invite_code" IS NOT NULL`)
@Check(
  `"duration_minutes" IS NULL OR ("duration_minutes" > 0 AND make_interval(mins => "duration_minutes") <= "end_at" - "start_at")`,
)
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

  @Column({ name: 'duration_minutes', type: 'int', nullable: true })
  durationMinutes: number | null;

  @Column({ type: 'varchar', length: 50, default: ContestStatus.DRAFT })
  @Index()
  status: ContestStatus;

  @Column({ type: 'varchar', length: 50, default: ContestVisibility.PUBLIC })
  visibility: ContestVisibility;

  @Column({
    name: 'invite_code',
    type: 'varchar',
    length: 64,
    nullable: true,
    unique: true,
    select: false,
  })
  inviteCode: string | null;

  @Column({ name: 'max_participants', type: 'int', nullable: true })
  maxParticipants: number | null;

  @Column({ name: 'submission_limit', type: 'int', nullable: true })
  submissionLimit: number | null;

  @Column({
    name: 'late_submission_policy',
    type: 'varchar',
    length: 50,
    default: LateSubmissionPolicy.ACCEPT_UNSCORED,
  })
  lateSubmissionPolicy: LateSubmissionPolicy;

  @Column({
    name: 'leaderboard_visibility',
    type: 'varchar',
    length: 50,
    default: LeaderboardVisibility.LIVE,
  })
  leaderboardVisibility: LeaderboardVisibility;

  @Column({
    name: 'scoring_strategy',
    type: 'varchar',
    length: 50,
    default: ContestScoringStrategy.BEST_SUBMISSION,
  })
  scoringStrategy: ContestScoringStrategy;

  @Column({ name: 'scoring_configuration', type: 'jsonb', default: {} })
  scoringConfiguration: Record<string, unknown>;

  @Column({ name: 'ranking_configuration', type: 'jsonb', default: {} })
  rankingConfiguration: Record<string, unknown>;

  @Column({ name: 'learning_path_id', type: 'uuid', nullable: true })
  @Index()
  learningPathId: string | null;

  @ManyToOne(() => LearningPathEntity, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'learning_path_id' })
  learningPath: LearningPathEntity | null;

  @OneToMany(() => ContestExerciseEntity, (exercise) => exercise.contest)
  exercises: ContestExerciseEntity[];
}

@Entity('contest_exercises')
@Index(['contestId', 'exerciseId'], { unique: true })
@Check('"maximum_score" > 0')
@Check('"scoring_weight" >= 0')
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
@Check('"deadline_at" >= "started_at"')
export class ContestParticipantEntity extends BaseModel {
  @Column({ name: 'contest_id', type: 'uuid' })
  contestId: string;

  @ManyToOne(() => ContestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contest_id' })
  contest: ContestEntity;

  @Column({ name: 'learner_reference', length: 255 })
  learnerReference: string;

  @Column({
    name: 'display_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  displayName: string | null;

  @Column({ name: 'avatar_seed', type: 'varchar', length: 255, nullable: true })
  avatarSeed: string | null;

  @Column({ name: 'avatar_url', type: 'text', nullable: true })
  avatarUrl: string | null;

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

  @Column({ name: 'started_at', type: 'timestamptz' })
  startedAt: Date;

  @Column({ name: 'deadline_at', type: 'timestamptz' })
  deadlineAt: Date;

  @Column({ ...score, name: 'final_score', nullable: true })
  finalScore: number | null;

  @Column({ name: 'final_rank', type: 'int', nullable: true })
  finalRank: number | null;

  @Column({ name: 'disqualified_at', type: 'timestamptz', nullable: true })
  disqualifiedAt: Date | null;

  @Column({ name: 'disqualification_reason', type: 'text', nullable: true })
  disqualificationReason: string | null;
}

@Entity('contest_submissions')
@Index(['contestParticipantId', 'contestExerciseId', 'attemptNumber'], {
  unique: true,
})
@Check(enumCheck('status', ContestSubmissionStatus))
@Check('"attempt_number" > 0')
@Check('"score" IS NULL OR "score" >= 0')
@Check(`NOT "is_late" OR "status" IN ('unscored', 'rejected')`)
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

  @Column({ name: 'attempt_number', type: 'int' })
  attemptNumber: number;

  @Column({ name: 'submitted_at', type: 'timestamptz', default: () => 'now()' })
  submittedAt: Date;

  @Column({ name: 'is_late', default: false })
  isLate: boolean;

  @Column({
    type: 'varchar',
    length: 50,
    default: ContestSubmissionStatus.PENDING,
  })
  status: ContestSubmissionStatus;

  @Column({ ...score, nullable: true })
  score: number | null;

  @Column({ name: 'scored_at', type: 'timestamptz', nullable: true })
  scoredAt: Date | null;
}

@Entity('contest_exercise_scores')
@Index(['contestParticipantId', 'contestExerciseId'], { unique: true })
@Check('"score" >= 0')
@Check('"attempts" >= 0')
@Check('"best_submission_id" IS NULL OR "achieved_at" IS NOT NULL')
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

  @Column({ name: 'achieved_at', type: 'timestamptz', nullable: true })
  achievedAt: Date | null;

  @Column({ type: 'int', default: 0 })
  attempts: number;
}

@Entity('contest_results')
@Index(['contestId', 'rank'])
@Index(['contestId', 'totalScore', 'lastImprovedAt'])
@Check('"total_score" >= 0')
@Check('"rank" IS NULL OR "rank" > 0')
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

  @Column({ name: 'last_improved_at', type: 'timestamptz', nullable: true })
  lastImprovedAt: Date | null;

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
