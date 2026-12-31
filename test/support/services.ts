import { DataSource } from 'typeorm';

import {
  AssessmentProfileEntity,
  AssessmentProfileVersionEntity,
  TestCaseEntity,
} from '@/database/models/assessment.models';
import {
  ContestEntity,
  ContestEventEntity,
  ContestExerciseEntity,
  ContestExerciseScoreEntity,
  ContestParticipantEntity,
  ContestResultEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { CourseEntity } from '@/database/models/courses.models';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import {
  ExerciseEntity,
  ExerciseFileEntity,
  ExerciseLanguageEntity,
} from '@/database/models/exercises.models';
import { LearningPathEntity } from '@/database/models/learning-paths.models';
import { LessonEntity } from '@/database/models/lessons.models';
import {
  EnrollmentEntity,
  ExerciseProgressEntity,
  LessonProgressEntity,
} from '@/database/models/progress.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import { AssessmentService } from '@/modules/assessment/assessment.service';
import type { ExecutionJobSettings } from '@/modules/execution-jobs/execution-jobs.config';
import { ExecutionJobsService } from '@/modules/execution-jobs/execution-jobs.service';
import type { MessageBus } from '@/modules/messaging/message-bus';
import { InMemoryMessageBus } from './message-bus';
import { ContestLeaderboardService } from '@/modules/contests/contest-leaderboard.service';
import { ContestParticipationService } from '@/modules/contests/contest-participation.service';
import { ContestsService } from '@/modules/contests/contests.service';
import { ExercisesService } from '@/modules/exercises/exercises.service';
import { ReviewsService } from '@/modules/grading/reviews.service';
import { SubmissionLifecycleService } from '@/modules/submission-lifecycle/submission-lifecycle.service';
import { ProgressService } from '@/modules/progress/progress.service';
import { SubmissionHistoryService } from '@/modules/submissions/submission-history.service';
import type { SubmissionSettings } from '@/modules/submissions/submissions.config';
import { SubmissionsService } from '@/modules/submissions/submissions.service';

export function assessmentProfilesService(db: DataSource) {
  return new AssessmentProfilesService(
    db.getRepository(AssessmentProfileEntity),
    db.getRepository(TestCaseEntity),
    db.getRepository(AssessmentProfileVersionEntity),
    db.getRepository(ExerciseEntity),
  );
}

export function progressService(db: DataSource) {
  return new ProgressService(
    db.getRepository(EnrollmentEntity),
    db.getRepository(LessonProgressEntity),
    db.getRepository(ExerciseProgressEntity),
    db.getRepository(LearningPathEntity),
    db.getRepository(CourseEntity),
    db.getRepository(LessonEntity),
  );
}

export function executionJobsService(
  db: DataSource,
  bus: MessageBus = new InMemoryMessageBus(),
  settings: Partial<ExecutionJobSettings> = {},
) {
  return new ExecutionJobsService(db.getRepository(ExecutionJobEntity), bus, {
    redispatchAfterMs: 1_800_000,
    retryBaseDelayMs: 15_000,
    maxLeaseMs: 7_200_000,
    sweepBatchSize: 50,
    outputRetentionMs: 2_592_000_000,
    purgeBatchSize: 500,
    ...settings,
  });
}

export function submissionsService(
  db: DataSource,
  bus: MessageBus = new InMemoryMessageBus(),
  settings: Partial<SubmissionSettings> = {},
) {
  return new SubmissionsService(
    db.getRepository(SubmissionEntity),
    db.getRepository(ExerciseEntity),
    progressService(db),
    assessmentProfilesService(db),
    executionJobsService(db, bus),
    submissionHistoryService(db),
    { maxActivePerLearner: 100, ...settings },
  );
}

export function submissionHistoryService(db: DataSource) {
  return new SubmissionHistoryService(
    db.getRepository(SubmissionEntity),
    new AssessmentService(),
  );
}

export function exercisesService(db: DataSource) {
  return new ExercisesService(
    db.getRepository(ExerciseEntity),
    db.getRepository(ExerciseFileEntity),
    db.getRepository(ExerciseLanguageEntity),
    db.getRepository(LessonEntity),
    db.getRepository(AssessmentProfileEntity),
    db.getRepository(TestCaseEntity),
  );
}

export function contestsService(db: DataSource) {
  return new ContestsService(
    db.getRepository(ContestEntity),
    db.getRepository(ContestExerciseEntity),
    db.getRepository(ContestParticipantEntity),
    db.getRepository(ContestEventEntity),
  );
}

export function contestLeaderboardService(db: DataSource) {
  return new ContestLeaderboardService(
    db.getRepository(ContestResultEntity),
    db.getRepository(ContestExerciseScoreEntity),
    contestsService(db),
  );
}

export function contestParticipationService(
  db: DataSource,
  bus: MessageBus = new InMemoryMessageBus(),
) {
  return new ContestParticipationService(
    db.getRepository(ContestEntity),
    db.getRepository(ContestSubmissionEntity),
    submissionsService(db, bus),
    submissionHistoryService(db),
    exercisesService(db),
  );
}

export function submissionLifecycleService(
  db: DataSource,
  bus: MessageBus = new InMemoryMessageBus(),
) {
  return new SubmissionLifecycleService(
    db.getRepository(SubmissionEntity),
    executionJobsService(db, bus),
    new AssessmentService(),
    progressService(db),
  );
}

export function reviewsService(db: DataSource) {
  return new ReviewsService(
    db.getRepository(ManualReviewEntity),
    new AssessmentService(),
    submissionLifecycleService(db),
  );
}
