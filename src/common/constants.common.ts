export enum Role {
  ADMIN = 'ADMIN',
  USER = 'USER',
}

export enum Permission {
  ACADEMY = 'academy',
}

export enum PublicationStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export enum Difficulty {
  BEGINNER = 'beginner',
  INTERMEDIATE = 'intermediate',
  ADVANCED = 'advanced',
}

export enum LessonContentType {
  MARKDOWN = 'markdown',
  VIDEO = 'video',
  INTERACTIVE = 'interactive',
}

export enum ExerciseType {
  CODING = 'coding',
  PROJECT = 'project',
  DEBUGGING = 'debugging',
}

export enum RuntimeType {
  CONTAINER = 'container',
  BROWSER = 'browser',
}

export enum ExecutionMode {
  BATCH = 'batch',
  INTERACTIVE = 'interactive',
}

export enum ExecutionProvider {
  JUDGE0 = 'judge0',
  BROWSER = 'browser',
}

export enum NetworkAccess {
  DISABLED = 'disabled',
  ENABLED = 'enabled',
}

export enum AssessmentType {
  TEST_SUITE = 'test_suite',
  OUTPUT_MATCH = 'output_match',
  STATIC_ANALYSIS = 'static_analysis',
}

export enum TestType {
  UNIT = 'unit',
  INTEGRATION = 'integration',
  OUTPUT = 'output',
  STATIC = 'static',
}

export enum SubmissionStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

export enum ExecutionJobStatus {
  QUEUED = 'queued',
  RUNNING = 'running',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  TIMED_OUT = 'timed_out',
  CANCELLED = 'cancelled',
}

export enum AssessmentStatus {
  PENDING = 'pending',
  PASSED = 'passed',
  FAILED = 'failed',
  ERROR = 'error',
}

export enum TestCaseResultStatus {
  PASSED = 'passed',
  FAILED = 'failed',
  ERROR = 'error',
  SKIPPED = 'skipped',
}

export enum ContestStatus {
  DRAFT = 'draft',
  SCHEDULED = 'scheduled',
  ACTIVE = 'active',
  ENDED = 'ended',
  FINALIZED = 'finalized',
  CANCELLED = 'cancelled',
}

export enum ContestVisibility {
  PUBLIC = 'public',
  PRIVATE = 'private',
}

export enum ContestParticipantStatus {
  REGISTERED = 'registered',
  ACTIVE = 'active',
  WITHDRAWN = 'withdrawn',
  DISQUALIFIED = 'disqualified',
}

export enum ContestSubmissionStatus {
  PENDING = 'pending',
  SCORED = 'scored',
  REJECTED = 'rejected',
}

export enum ContestEventType {
  PARTICIPANT_REGISTERED = 'participant_registered',
  PARTICIPANT_WITHDRAWN = 'participant_withdrawn',
  SUBMISSION_RECEIVED = 'submission_received',
  SCORE_UPDATED = 'score_updated',
  RESULTS_FINALIZED = 'results_finalized',
}

export enum EnrollmentStatus {
  ACTIVE = 'active',
  COMPLETED = 'completed',
  DROPPED = 'dropped',
}

export enum LessonProgressStatus {
  IN_PROGRESS = 'in_progress',
  COMPLETED = 'completed',
}

export enum ExerciseProgressStatus {
  ATTEMPTED = 'attempted',
  PASSED = 'passed',
}

export enum FileStatus {
  ACTIVE = 'active',
  QUARANTINED = 'quarantined',
  FAILED = 'failed',
  DELETED = 'deleted',
}

export enum FileMigrationStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}
