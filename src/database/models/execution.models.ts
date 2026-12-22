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
  RuntimeType,
} from '../../common/constants.common';
import { enumCheck } from '../../utils/enum';
import { BaseModel, ImmutableModel } from './base.models';
import { SubmissionEntity } from './submissions.models';

@Entity('execution_profiles')
@Check(enumCheck('runtime_type', RuntimeType))
@Check(enumCheck('execution_mode', ExecutionMode))
export class ExecutionProfileEntity extends BaseModel {
  @Column({ length: 255, unique: true })
  name: string;

  @Column({ name: 'runtime_type', type: 'varchar', length: 50 })
  runtimeType: RuntimeType;

  @Column({ length: 100 })
  technology: string;

  @Column({ name: 'execution_mode', type: 'varchar', length: 50 })
  executionMode: ExecutionMode;

  @Column({ name: 'entry_point', type: 'varchar', length: 500, nullable: true })
  entryPoint: string | null;

  @Column({ type: 'int', comment: 'milliseconds' })
  timeout: number;

  @Column({ name: 'memory_limit', type: 'int', comment: 'megabytes' })
  memoryLimit: number;

  @Column({ name: 'cpu_limit', type: 'int', comment: 'millicores' })
  cpuLimit: number;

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
