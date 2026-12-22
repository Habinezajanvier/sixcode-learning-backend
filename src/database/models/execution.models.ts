import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
} from 'typeorm';

import {
  ExecutionJobStatus,
  ExecutionMode,
  ExecutionProvider,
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
@Check(enumCheck('status', ExecutionJobStatus))
export class ExecutionJobEntity extends ImmutableModel {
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
  @Index()
  status: ExecutionJobStatus;

  @Column({ name: 'started_at', type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'int', nullable: true, comment: 'milliseconds' })
  duration: number | null;

  @Column({ name: 'exit_code', type: 'int', nullable: true })
  exitCode: number | null;

  @Column({ name: 'idempotency_key', length: 255, unique: true })
  idempotencyKey: string;

  @OneToOne(() => ExecutionResultEntity, (result) => result.executionJob)
  result: ExecutionResultEntity | null;
}

@Entity('execution_results')
export class ExecutionResultEntity extends ImmutableModel {
  @Column({ name: 'execution_job_id', type: 'uuid', unique: true })
  executionJobId: string;

  @OneToOne(() => ExecutionJobEntity, (job) => job.result, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'execution_job_id' })
  executionJob: ExecutionJobEntity;

  @Column({ type: 'text', nullable: true })
  stdout: string | null;

  @Column({ type: 'text', nullable: true })
  stderr: string | null;

  @Column({ name: 'error_details', type: 'jsonb', nullable: true })
  errorDetails: Record<string, unknown> | null;

  @Column({ name: 'resource_usage', type: 'jsonb', nullable: true })
  resourceUsage: Record<string, unknown> | null;
}
