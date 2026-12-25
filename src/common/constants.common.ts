/** Every route is served under this prefix. */
export const API_PREFIX = 'api/v1';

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

export enum VideoSourceKind {
  EXTERNAL = 'external',
  FILE = 'file',
}

export enum VideoProvider {
  YOUTUBE = 'youtube',
  VIMEO = 'vimeo',
}

export enum InteractiveKind {
  EXERCISE = 'exercise',
  EMBED = 'embed',
}

export enum EmbedProvider {
  CODEPEN = 'codepen',
  STACKBLITZ = 'stackblitz',
  CODESANDBOX = 'codesandbox',
}

export enum ExerciseVisibility {
  PUBLIC = 'public',
  CONTEST_ONLY = 'contest_only',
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
  OUTPUT_MATCH = 'output_match',
  FUNCTION = 'function',
  TEST_SUITE = 'test_suite',
  STATIC_ANALYSIS = 'static_analysis',
  CUSTOM = 'custom',
}

export enum GradingStrategy {
  BINARY = 'binary',
  PARTIAL = 'partial',
  MANUAL = 'manual',
}

export enum RoundingMode {
  HALF_UP = 'half_up',
  DOWN = 'down',
  UP = 'up',
}

export enum ReviewStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export enum FeedbackVisibility {
  SCORE_ONLY = 'score_only',
  SUMMARY = 'summary',
  DETAILED = 'detailed',
}

export enum ComparisonMode {
  EXACT = 'exact',
  TRIMMED = 'trimmed',
  WHITESPACE_INSENSITIVE = 'whitespace_insensitive',
  STRUCTURAL = 'structural',
}

export enum TestType {
  UNIT = 'unit',
  INTEGRATION = 'integration',
  OUTPUT = 'output',
  STATIC = 'static',
}

export enum SubmissionStatus {
  PENDING = 'pending',
  QUEUED = 'queued',
  RUNNING = 'running',
  EXECUTED = 'executed',
  ASSESSING = 'assessing',
  AWAITING_REVIEW = 'awaiting_review',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export enum SubmissionContext {
  PRACTICE = 'practice',
  CONTEST = 'contest',
}

export enum SubmissionFailureReason {
  PROVIDER_ERROR = 'provider_error',
  WORKER_ERROR = 'worker_error',
  INFRASTRUCTURE_TIMEOUT = 'infrastructure_timeout',
  ASSESSMENT_ERROR = 'assessment_error',
}

export enum ExecutionJobStatus {
  QUEUED = 'queued',
  RUNNING = 'running',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  TIMED_OUT = 'timed_out',
  CANCELLED = 'cancelled',
}

export enum ExecutionFailureReason {
  INVALID_JOB = 'invalid_job',
  PROVIDER_ERROR = 'provider_error',
  WORKER_ERROR = 'worker_error',
  INFRASTRUCTURE_TIMEOUT = 'infrastructure_timeout',
}

export enum ExecutionRunStatus {
  COMPLETED = 'completed',
  COMPILATION_ERROR = 'compilation_error',
  RUNTIME_ERROR = 'runtime_error',
  TIME_LIMIT_EXCEEDED = 'time_limit_exceeded',
  MEMORY_LIMIT_EXCEEDED = 'memory_limit_exceeded',
  OUTPUT_LIMIT_EXCEEDED = 'output_limit_exceeded',
  INTERNAL_ERROR = 'internal_error',
}

export enum CompilationStatus {
  NOT_REQUIRED = 'not_required',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
}

export enum ExecutionState {
  QUEUED = 'queued',
  RUNNING = 'running',
  FINISHED = 'finished',
}

export enum AssessmentStatus {
  PENDING = 'pending',
  COMPLETED = 'completed',
  AWAITING_REVIEW = 'awaiting_review',
  ERROR = 'error',
}

export enum AssessmentFailureReason {
  INVALID_SUBMISSION = 'invalid_submission',
  COMPILATION_ERROR = 'compilation_error',
  ASSESSMENT_TIMEOUT = 'assessment_timeout',
  INFRASTRUCTURE_ERROR = 'infrastructure_error',
}

export enum TestCaseResultStatus {
  PASSED = 'passed',
  FAILED = 'failed',
  ERROR = 'error',
  SKIPPED = 'skipped',
}

export enum TestFailureReason {
  WRONG_ANSWER = 'wrong_answer',
  COMPILATION_ERROR = 'compilation_error',
  RUNTIME_ERROR = 'runtime_error',
  TIME_LIMIT_EXCEEDED = 'time_limit_exceeded',
  MEMORY_LIMIT_EXCEEDED = 'memory_limit_exceeded',
  OUTPUT_LIMIT_EXCEEDED = 'output_limit_exceeded',
  INFRASTRUCTURE_ERROR = 'infrastructure_error',
}

export enum ContestStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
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
  UNSCORED = 'unscored',
  REJECTED = 'rejected',
}

export enum LateSubmissionPolicy {
  ACCEPT_UNSCORED = 'accept_unscored',
  REJECT = 'reject',
}

export enum LeaderboardVisibility {
  LIVE = 'live',
  AFTER_END = 'after_end',
  HIDDEN = 'hidden',
}

export enum ContestScoringStrategy {
  BEST_SUBMISSION = 'best_submission',
}

export enum ContestEventType {
  CONTEST_PUBLISHED = 'contest_published',
  CONTEST_UNPUBLISHED = 'contest_unpublished',
  CONTEST_CANCELLED = 'contest_cancelled',
  STATUS_CHANGED = 'status_changed',
  PARTICIPANT_REGISTERED = 'participant_registered',
  PARTICIPANT_WITHDRAWN = 'participant_withdrawn',
  PARTICIPANT_DISQUALIFIED = 'participant_disqualified',
  PARTICIPANT_REINSTATED = 'participant_reinstated',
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
