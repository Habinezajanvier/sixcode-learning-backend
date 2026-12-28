import {
  Check,
  Column,
  Entity,
  Generated,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';

import {
  CompilationStatus,
  ExecutionFailureReason,
  ExecutionJobStatus,
  ExecutionMode,
  ExecutionProvider,
  ExecutionRunStatus,
  NetworkAccess,
  RuntimeType,
} from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel, ImmutableModel } from './base.models';
import { SubmissionEntity } from './submissions.models';

export interface ExecutionSandbox {
  allowedCapabilities?: string[];
  restrictedCapabilities?: string[];
  readOnlyPaths?: string[];
  writablePaths?: string[];
  maxProcesses?: number;
  maxFileSize?: number;
}

export interface ExecutionSettings {
  executionProfileId: string;
  provider: ExecutionProvider;
  runtimeType: RuntimeType;
  language: string;
  languageVersion: string | null;
  providerLanguageKey: string | null;
  executionMode: ExecutionMode;
  entryPoint: string | null;
  compileCommand: string | null;
  runCommand: string | null;
  timeLimit: number;
  timeout: number;
  memoryLimit: number;
  cpuLimit: number;
  maxOutputSize: number;
  maxSourceSize: number;
  environment: Record<string, string>;
  networkAccess: NetworkAccess;
  sandbox: ExecutionSandbox;
  maxRetries: number;
  configuration: Record<string, unknown>;
}

@Entity('execution_profiles')
@Index(['language', 'languageVersion'])
@Check(enumCheck('runtime_type', RuntimeType))
@Check(enumCheck('execution_mode', ExecutionMode))
@Check(enumCheck('provider', ExecutionProvider))
@Check(enumCheck('network_access', NetworkAccess))
@Check(`("runtime_type" = 'browser') = ("provider" = 'browser')`)
@Check('"time_limit" > 0 AND "timeout" >= "time_limit"')
@Check('"memory_limit" > 0 AND "cpu_limit" > 0')
@Check('"max_output_size" > 0 AND "max_source_size" > 0')
@Check('"max_retries" BETWEEN 0 AND 10')
export class ExecutionProfileEntity extends BaseModel {
  @Column({ length: 255, unique: true })
  name: string;

  @Column({ name: 'runtime_type', type: 'varchar', length: 50 })
  runtimeType: RuntimeType;

  @Column({ type: 'varchar', length: 50, default: ExecutionProvider.JUDGE0 })
  provider: ExecutionProvider;

  @Column({ length: 100 })
  language: string;

  @Column({
    name: 'language_version',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  languageVersion: string | null;

  @Column({
    name: 'provider_language_key',
    type: 'varchar',
    length: 100,
    nullable: true,
  })
  providerLanguageKey: string | null;

  @Column({ name: 'execution_mode', type: 'varchar', length: 50 })
  executionMode: ExecutionMode;

  @Column({ name: 'entry_point', type: 'varchar', length: 500, nullable: true })
  entryPoint: string | null;

  @Column({
    name: 'compile_command',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  compileCommand: string | null;

  @Column({
    name: 'run_command',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  runCommand: string | null;

  @Column({ name: 'time_limit', type: 'int', comment: 'milliseconds' })
  timeLimit: number;

  @Column({ type: 'int', comment: 'milliseconds' })
  timeout: number;

  @Column({ name: 'memory_limit', type: 'int', comment: 'megabytes' })
  memoryLimit: number;

  @Column({ name: 'cpu_limit', type: 'int', comment: 'millicores' })
  cpuLimit: number;

  @Column({
    name: 'max_output_size',
    type: 'int',
    default: 65536,
    comment: 'bytes',
  })
  maxOutputSize: number;

  @Column({
    name: 'max_source_size',
    type: 'int',
    default: 262144,
    comment: 'bytes',
  })
  maxSourceSize: number;

  @Column({ type: 'jsonb', default: {} })
  environment: Record<string, string>;

  @Column({
    name: 'network_access',
    type: 'varchar',
    length: 50,
    default: NetworkAccess.DISABLED,
  })
  networkAccess: NetworkAccess;

  @Column({ type: 'jsonb', default: {} })
  sandbox: ExecutionSandbox;

  @Column({ name: 'max_retries', type: 'int', default: 2 })
  maxRetries: number;

  @Column({ type: 'jsonb', default: {} })
  configuration: Record<string, unknown>;
}

@Entity('execution_jobs')
@Index(['status', 'leaseExpiresAt'])
@Index(['status', 'availableAt'])
@Index(['submissionId'], {
  unique: true,
  where: `"status" IN ('queued', 'running')`,
})
@Index(['completedAt'], {
  where: `"status" = 'succeeded' AND "output_purged_at" IS NULL`,
})
@Check(enumCheck('status', ExecutionJobStatus))
@Check(enumCheck('failure_reason', ExecutionFailureReason))
@Check('"attempt" >= 0')
export class ExecutionJobEntity extends BaseModel {
  @Column({ name: 'submission_id', type: 'uuid' })
  @Index()
  submissionId: string;

  @ManyToOne(() => SubmissionEntity, (submission) => submission.executionJobs, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'submission_id' })
  submission: SubmissionEntity;

  @Column({ name: 'execution_profile_id', type: 'uuid' })
  @Index()
  executionProfileId: string;

  @ManyToOne(() => ExecutionProfileEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'execution_profile_id' })
  executionProfile: ExecutionProfileEntity;

  @Column({ type: 'varchar', length: 50, default: ExecutionJobStatus.QUEUED })
  status: ExecutionJobStatus;

  @Column({ type: 'int', default: 0 })
  attempt: number;

  @Column({ name: 'idempotency_key', length: 255, unique: true })
  idempotencyKey: string;

  @Column({ name: 'correlation_id', type: 'uuid' })
  @Generated('uuid')
  @Index()
  correlationId: string;

  @Column({ name: 'lease_expires_at', type: 'timestamptz', nullable: true })
  leaseExpiresAt: Date | null;

  @Column({
    name: 'available_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  availableAt: Date;

  @Column({ name: 'dispatched_at', type: 'timestamptz', nullable: true })
  dispatchedAt: Date | null;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'time_budget_exhausted', default: false })
  timeBudgetExhausted: boolean;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({
    name: 'failure_reason',
    type: 'varchar',
    length: 50,
    nullable: true,
  })
  failureReason: ExecutionFailureReason | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ name: 'output_purged_at', type: 'timestamptz', nullable: true })
  outputPurgedAt: Date | null;

  @OneToMany(() => ExecutionRunEntity, (run) => run.executionJob)
  runs: ExecutionRunEntity[];
}

@Entity('execution_runs')
@Index(['executionJobId', 'position'], { unique: true })
@Check(enumCheck('status', ExecutionRunStatus))
@Check(enumCheck('compilation_status', CompilationStatus))
export class ExecutionRunEntity extends ImmutableModel {
  @Column({ name: 'execution_job_id', type: 'uuid' })
  executionJobId: string;

  @ManyToOne(() => ExecutionJobEntity, (job) => job.runs, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'execution_job_id' })
  executionJob: ExecutionJobEntity;

  @Column({ name: 'test_case_id', type: 'uuid', nullable: true })
  testCaseId: string | null;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'varchar', length: 50 })
  status: ExecutionRunStatus;

  @Column({
    name: 'compilation_status',
    type: 'varchar',
    length: 50,
    default: CompilationStatus.NOT_REQUIRED,
  })
  compilationStatus: CompilationStatus;

  @Column({ name: 'output_truncated', default: false })
  outputTruncated: boolean;

  @Column({ type: 'text', nullable: true })
  stdout: string | null;

  @Column({ type: 'text', nullable: true })
  stderr: string | null;

  @Column({ name: 'compile_output', type: 'text', nullable: true })
  compileOutput: string | null;

  @Column({ name: 'exit_code', type: 'int', nullable: true })
  exitCode: number | null;

  @Column({ name: 'time_ms', type: 'int', nullable: true })
  timeMs: number | null;

  @Column({ name: 'memory_kb', type: 'int', nullable: true })
  memoryKb: number | null;

  @Column({
    name: 'provider_reference',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  providerReference: string | null;

  @Column({ name: 'error_details', type: 'jsonb', nullable: true })
  errorDetails: Record<string, unknown> | null;
}
