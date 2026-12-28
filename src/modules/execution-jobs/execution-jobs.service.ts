import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';

import {
  AssessmentType,
  ExecutionFailureReason,
  ExecutionJobStatus,
  ExecutionProvider,
  SubmissionStatus,
} from '@/common/constants.common';
import { AssessmentProfileVersionEntity } from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { logger } from '@/utils/logger';
import { withFunctionHarness } from '../assessment/function-harness';
import {
  type CompletedRun,
  EXCHANGES,
  type ExecutionCleanupMessage,
  type ExecutionFailure,
  type ExecutionJobMessage,
  type ExecutionResultMessage,
  MESSAGE_VERSION,
  parseResultMessage,
  QUEUES,
} from '../execution/execution-messages';
import { MESSAGE_BUS, type MessageBus } from '../messaging/message-bus';
import {
  COMPLETED_STATUSES,
  transitionSubmission,
} from '../submissions/submission-lifecycle';
import {
  EXECUTION_JOB_SETTINGS,
  type ExecutionJobSettings,
} from './execution-jobs.config';
import { ACTIVE_JOB_STATUSES, canTransitionJob } from './execution-job-states';
import {
  planRuns,
  retryDelayMs,
  submissionFailureReason,
} from './execution-plan';

type CleanupMessage = ExecutionCleanupMessage & { messageId: string };

interface Applied {
  cleanup: CleanupMessage | null;
  executedSubmissionId: string | null;
}

const NOTHING: Applied = { cleanup: null, executedSubmissionId: null };

const MAX_PURGE_BATCHES = 20;

const PURGE_OUTPUT = `
  WITH due AS (
    SELECT job.id
    FROM execution_jobs job
    JOIN submissions submission ON submission.id = job.submission_id
    WHERE job.status = $1
      AND job.output_purged_at IS NULL
      AND job.completed_at < $2
      AND submission.status = ANY($3)
    ORDER BY job.completed_at
    LIMIT $4
    FOR UPDATE OF job SKIP LOCKED
  ), runs AS (
    UPDATE execution_runs
    SET stdout = NULL, stderr = NULL, compile_output = NULL, error_details = NULL
    WHERE execution_job_id IN (SELECT id FROM due)
  )
  UPDATE execution_jobs
  SET output_purged_at = now()
  WHERE id IN (SELECT id FROM due)
  RETURNING id`;

@Injectable()
export class ExecutionJobsService {
  constructor(
    @InjectRepository(ExecutionJobEntity)
    private readonly jobRepo: Repository<ExecutionJobEntity>,

    @Inject(MESSAGE_BUS)
    private readonly bus: MessageBus,

    @Inject(EXECUTION_JOB_SETTINGS)
    private readonly settings: ExecutionJobSettings,
  ) {}

  async enqueue(manager: EntityManager, submission: SubmissionEntity) {
    const job = await manager.save(
      manager.create(ExecutionJobEntity, {
        submissionId: submission.id,
        executionProfileId: submission.executionProfileId!,
        attempt: 1,
        idempotencyKey: `${submission.id}:1`,
      }),
    );

    await transitionSubmission(manager, submission.id, SubmissionStatus.QUEUED);

    return job;
  }

  async dispatchPending(submissionId: string) {
    const job = await this.jobRepo.findOneBy({
      submissionId,
      status: ExecutionJobStatus.QUEUED,
    });

    if (job) await this.dispatch(job).catch(() => undefined);
  }

  async dispatch(job: ExecutionJobEntity) {
    try {
      const message = await this.jobMessage(job);

      await this.bus.publish(QUEUES.JOBS, message, {
        messageId: job.idempotencyKey,
        correlationId: job.correlationId,
      });
      await this.jobRepo.update(
        { id: job.id, status: ExecutionJobStatus.QUEUED },
        { dispatchedAt: () => 'now()' },
      );
    } catch (error) {
      logger.error(error, { jobId: job.id, action: 'dispatch execution job' });
      throw error;
    }
  }

  async handleResult(body: unknown): Promise<string | null> {
    const message = parseResultMessage(body);

    const applied = await this.jobRepo.manager.transaction(async (manager) => {
      const job = await manager.findOne(ExecutionJobEntity, {
        where: { id: message.jobId },
        lock: { mode: 'pessimistic_write' },
      });

      if (
        !job ||
        job.correlationId !== message.correlationId ||
        job.attempt !== message.attempt ||
        !ACTIVE_JOB_STATUSES.includes(job.status)
      ) {
        logger.info('Ignoring a stale execution result', {
          jobId: message.jobId,
          attempt: message.attempt,
          type: message.type,
        });
        return NOTHING;
      }

      return this.apply(manager, job, message);
    });

    if (applied.cleanup) await this.requestCleanup(applied.cleanup);

    return applied.executedSubmissionId;
  }

  async retry(manager: EntityManager, submissionId: string) {
    const job = await manager.findOneOrFail(ExecutionJobEntity, {
      where: { submissionId },
      order: { attempt: 'DESC' },
    });
    const { maxRetries } = await this.submissionSettings(manager, submissionId);
    if (job.attempt > maxRetries) return false;

    await this.scheduleRetry(manager, job);
    return true;
  }

  async cancelActive(manager: EntityManager, submissionId: string) {
    const { raw } = await manager
      .createQueryBuilder()
      .update(ExecutionJobEntity)
      .set({
        status: ExecutionJobStatus.CANCELLED,
        completedAt: () => 'now()',
        leaseExpiresAt: null,
      })
      .where({ submissionId, status: In(ACTIVE_JOB_STATUSES) })
      .returning(['id'])
      .execute();

    return (raw as { id: string }[]).map(({ id }) => id);
  }

  async announceCancellations(jobIds: string[]) {
    for (const jobId of jobIds) {
      await this.bus
        .broadcast(
          EXCHANGES.CANCELLATIONS,
          { version: MESSAGE_VERSION, jobId },
          { messageId: `${jobId}:cancelled` },
        )
        .catch((error: unknown) =>
          logger.warn('Could not announce a cancelled execution job', {
            jobId,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
    }
  }

  async sweep(now = new Date()) {
    const expired = await this.jobRepo
      .createQueryBuilder('job')
      .select('job.id')
      .where('job.status = :running', { running: ExecutionJobStatus.RUNNING })
      .andWhere('job.leaseExpiresAt < :now', { now })
      .limit(this.settings.sweepBatchSize)
      .getMany();

    for (const { id } of expired) {
      await this.jobRepo.manager.transaction(async (manager) => {
        const job = await manager
          .createQueryBuilder(ExecutionJobEntity, 'job')
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .where('job.id = :id', { id })
          .andWhere('job.status = :running', {
            running: ExecutionJobStatus.RUNNING,
          })
          .andWhere('job.leaseExpiresAt < :now', { now })
          .getOne();

        if (!job) return;

        await this.fail(manager, job, ExecutionJobStatus.TIMED_OUT, {
          reason: ExecutionFailureReason.INFRASTRUCTURE_TIMEOUT,
          retryable: true,
          message:
            'The worker did not report a result before its lease expired',
          details: {},
        });
      });
    }

    const due = await this.jobRepo
      .createQueryBuilder('job')
      .where('job.status = :queued', { queued: ExecutionJobStatus.QUEUED })
      .andWhere('job.availableAt <= :now', { now })
      .andWhere(
        '(job.dispatchedAt IS NULL OR job.dispatchedAt < :redispatchBefore)',
        {
          redispatchBefore: new Date(
            now.getTime() - this.settings.redispatchAfterMs,
          ),
        },
      )
      .orderBy('job.availableAt', 'ASC')
      .limit(this.settings.sweepBatchSize)
      .getMany();

    let dispatched = 0;
    for (const job of due) {
      await this.dispatch(job).then(
        () => (dispatched += 1),
        () => undefined,
      );
    }

    return { timedOut: expired.length, dispatched };
  }

  async purgeOutput(now = new Date()) {
    const before = new Date(now.getTime() - this.settings.outputRetentionMs);
    let purged = 0;

    for (let batch = 0; batch < MAX_PURGE_BATCHES; batch++) {
      const [rows] = await this.jobRepo.query<[unknown[], number]>(
        PURGE_OUTPUT,
        [
          ExecutionJobStatus.SUCCEEDED,
          before,
          COMPLETED_STATUSES,
          this.settings.purgeBatchSize,
        ],
      );
      purged += rows.length;
      if (rows.length < this.settings.purgeBatchSize) break;
    }

    if (purged) logger.info('Purged old execution output', { jobs: purged });
    return purged;
  }

  private async apply(
    manager: EntityManager,
    job: ExecutionJobEntity,
    message: ExecutionResultMessage,
  ): Promise<Applied> {
    switch (message.type) {
      case 'started': {
        if (!canTransitionJob(job.status, ExecutionJobStatus.RUNNING)) {
          return NOTHING;
        }

        const leaseMs = Math.min(message.leaseMs, this.settings.maxLeaseMs);
        await manager.update(ExecutionJobEntity, job.id, {
          status: ExecutionJobStatus.RUNNING,
          startedAt: () => 'now()',
          leaseExpiresAt: new Date(Date.now() + leaseMs),
        });
        await transitionSubmission(
          manager,
          job.submissionId,
          SubmissionStatus.RUNNING,
        );
        return NOTHING;
      }

      case 'completed':
        return {
          cleanup: await this.complete(
            manager,
            job,
            message.runs,
            message.timeBudgetExhausted ?? false,
          ),
          executedSubmissionId: job.submissionId,
        };

      case 'failed':
        await this.fail(
          manager,
          job,
          ExecutionJobStatus.FAILED,
          message.failure,
        );
        return NOTHING;
    }
  }

  private async complete(
    manager: EntityManager,
    job: ExecutionJobEntity,
    runs: CompletedRun[],
    timeBudgetExhausted: boolean,
  ): Promise<CleanupMessage | null> {
    if (runs.length) {
      await manager
        .createQueryBuilder()
        .insert()
        .into(ExecutionRunEntity)
        .values(
          runs.map(({ position, testCaseId, result }) => ({
            executionJobId: job.id,
            testCaseId,
            position,
            status: result.status,
            compilationStatus: result.compilation,
            outputTruncated: result.outputTruncated,
            stdout: result.stdout,
            stderr: result.stderr,
            compileOutput: result.compileOutput,
            exitCode: result.exitCode,
            timeMs: result.timeMs,
            memoryKb: result.memoryKb,
            providerReference: result.providerReference,
            errorDetails: result.error ? { ...result.error } : null,
          })),
        )
        .orIgnore()
        .execute();
    }

    await manager.update(ExecutionJobEntity, job.id, {
      status: ExecutionJobStatus.SUCCEEDED,
      startedAt: () => 'COALESCE("started_at", now())',
      completedAt: () => 'now()',
      leaseExpiresAt: null,
      timeBudgetExhausted,
    });
    await transitionSubmission(
      manager,
      job.submissionId,
      SubmissionStatus.RUNNING,
    );
    await transitionSubmission(
      manager,
      job.submissionId,
      SubmissionStatus.EXECUTED,
    );

    const references = runs
      .map((run) => run.result.providerReference)
      .filter((reference): reference is string => Boolean(reference));
    if (!references.length) return null;

    const { provider } = await this.submissionSettings(
      manager,
      job.submissionId,
    );

    return {
      version: MESSAGE_VERSION,
      messageId: `${job.idempotencyKey}:cleanup`,
      provider,
      references,
    };
  }

  private async fail(
    manager: EntityManager,
    job: ExecutionJobEntity,
    status: ExecutionJobStatus,
    failure: ExecutionFailure,
  ) {
    await manager.update(ExecutionJobEntity, job.id, {
      status,
      completedAt: () => 'now()',
      leaseExpiresAt: null,
      failureReason: failure.reason,
      errorMessage: failure.message,
    });

    const { maxRetries } = await this.submissionSettings(
      manager,
      job.submissionId,
    );

    if (failure.retryable && job.attempt <= maxRetries) {
      await this.scheduleRetry(manager, job);
      return;
    }

    await transitionSubmission(
      manager,
      job.submissionId,
      SubmissionStatus.FAILED,
      { failureReason: submissionFailureReason(failure.reason) },
    );
  }

  private async scheduleRetry(manager: EntityManager, job: ExecutionJobEntity) {
    const attempt = job.attempt + 1;
    const delayMs = retryDelayMs(job.attempt, this.settings.retryBaseDelayMs);

    await manager.save(
      manager.create(ExecutionJobEntity, {
        submissionId: job.submissionId,
        executionProfileId: job.executionProfileId,
        attempt,
        idempotencyKey: `${job.submissionId}:${attempt}`,
        availableAt: new Date(Date.now() + delayMs),
      }),
    );
    await transitionSubmission(
      manager,
      job.submissionId,
      SubmissionStatus.QUEUED,
    );
  }

  private async submissionSettings(manager: EntityManager, id: string) {
    const submission = await manager.findOneOrFail(SubmissionEntity, {
      where: { id },
      select: { id: true, executionSettings: true },
    });

    return {
      provider:
        submission.executionSettings?.provider ?? ExecutionProvider.JUDGE0,
      maxRetries: submission.executionSettings?.maxRetries ?? 0,
    };
  }

  private async jobMessage(
    job: ExecutionJobEntity,
  ): Promise<ExecutionJobMessage> {
    const submission = await this.jobRepo.manager.findOneOrFail(
      SubmissionEntity,
      {
        where: { id: job.submissionId },
        select: {
          id: true,
          sourceSnapshot: true,
          executionSettings: true,
          assessmentSettings: true,
          assessmentProfileVersionId: true,
        },
      },
    );
    const version = submission.assessmentProfileVersionId
      ? await this.jobRepo.manager.findOneBy(AssessmentProfileVersionEntity, {
          id: submission.assessmentProfileVersionId,
        })
      : null;
    const program =
      version?.snapshot.rules.assessmentType === AssessmentType.FUNCTION
        ? withFunctionHarness(
            submission.executionSettings!,
            submission.sourceSnapshot,
          )
        : {
            settings: submission.executionSettings!,
            files: submission.sourceSnapshot,
          };

    return {
      version: MESSAGE_VERSION,
      jobId: job.id,
      submissionId: submission.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      ...program,
      runs: planRuns(version?.snapshot ?? null),
      stopOnFailure: submission.assessmentSettings?.stopOnFirstFailure ?? false,
      ...(submission.assessmentSettings && {
        timeBudgetMs: submission.assessmentSettings.timeout,
      }),
    };
  }

  private async requestCleanup({ messageId, ...message }: CleanupMessage) {
    await this.bus
      .publish(QUEUES.CLEANUP, message, { messageId })
      .catch((error: unknown) =>
        logger.warn('Could not request provider cleanup', {
          messageId,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
  }
}
