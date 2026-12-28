import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';

import {
  CompilationStatus,
  ExecutionFailureReason,
  ExecutionJobStatus,
  ExecutionRunStatus,
} from '@/common/constants.common';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ExecutionJobsService } from '@/modules/execution-jobs/execution-jobs.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import { executionJobsService, submissionsService } from './support/services';

const source = [{ path: 'main.py', content: 'print(input())' }];
const MINUTE = 60_000;

describe('execution jobs', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let submissions: SubmissionsService;
  let jobs: ExecutionJobsService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const submit = async (learner = 'learner') => {
    const created = await submissions.create(learner, {
      exerciseId: ids.exercise,
      sourceSnapshot: source,
    });
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId: created.id });

    return { submissionId: created.id, job };
  };

  const submission = (id: string) =>
    db.getRepository(SubmissionEntity).findOneByOrFail({ id });

  const jobsOf = (submissionId: string) =>
    db
      .getRepository(ExecutionJobEntity)
      .find({ where: { submissionId }, order: { attempt: 'ASC' } });

  const event = (job: ExecutionJobEntity, body: Record<string, unknown>) =>
    jobs.handleResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker-1',
      ...body,
    });

  const started = (job: ExecutionJobEntity, leaseMs = 60_000) =>
    event(job, {
      type: 'started',
      startedAt: new Date().toISOString(),
      leaseMs,
    });

  const completed = (
    job: ExecutionJobEntity,
    references = ['tok-1', 'tok-2'],
  ) =>
    event(job, {
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: references.map((reference, position) => ({
        position,
        testCaseId: null,
        result: {
          ...providerResult({
            providerReference: reference,
            stdout: `${position}\n`,
          }),
          outputTruncated: position === 1,
        },
      })),
    });

  const failed = (job: ExecutionJobEntity, retryable: boolean) =>
    event(job, {
      type: 'failed',
      finishedAt: new Date().toISOString(),
      failure: {
        reason: ExecutionFailureReason.PROVIDER_ERROR,
        retryable,
        message: 'Judge0 is unreachable',
        details: {},
      },
    });

  beforeAll(async () => {
    db = await latestDataSource();

    const moduleId = await seedModule(db);
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000, 2)`,
    );
    const profile = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    ids.visibleCase = await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position)
       VALUES ($1, 'Visible', 'output', 'hello', 'hello', 0)`,
      [profile],
    );
    ids.hiddenCase = await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, is_hidden, position, time_limit)
       VALUES ($1, 'Hidden', 'output', 'secret', 'secret', true, 1, 500)`,
      [profile],
    );
    ids.exercise = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id)
       VALUES ($1, 'Echo', 'beginner', 'published', $2)`,
      [moduleId, profile],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.exercise, python],
    );
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    submissions = submissionsService(db, bus);
    jobs = executionJobsService(db, bus, { retryBaseDelayMs: 15_000 });
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('dispatching', () => {
    it('queues a job with the submission and publishes it after commit', async () => {
      const { submissionId, job } = await submit();
      const [message] = bus.on(QUEUES.JOBS) as unknown as ExecutionJobMessage[];

      expect(job).toMatchObject({
        status: 'queued',
        attempt: 1,
        idempotencyKey: `${submissionId}:1`,
      });
      expect(job.dispatchedAt).toBeInstanceOf(Date);
      expect((await submission(submissionId)).status).toBe('queued');
      expect(bus.published[0].options).toEqual({
        messageId: `${submissionId}:1`,
        correlationId: job.correlationId,
      });
      expect(message).toMatchObject({
        jobId: job.id,
        submissionId,
        attempt: 1,
        files: source,
        settings: { providerLanguageKey: '71', maxRetries: 2 },
        runs: [
          {
            position: 0,
            testCaseId: ids.visibleCase,
            stdin: 'hello',
            timeLimit: null,
          },
          {
            position: 1,
            testCaseId: ids.hiddenCase,
            stdin: 'secret',
            timeLimit: 500,
          },
        ],
      });
    });

    it('keeps the submission when RabbitMQ is down and publishes it later', async () => {
      bus.failPublishing = true;
      const { job } = await submit();

      expect(job.status).toBe('queued');
      expect(job.dispatchedAt).toBeNull();

      bus.failPublishing = false;
      await jobs.sweep();

      expect(bus.on(QUEUES.JOBS).map((message) => message.jobId)).toContain(
        job.id,
      );
      expect(
        (
          await db
            .getRepository(ExecutionJobEntity)
            .findOneByOrFail({ id: job.id })
        ).dispatchedAt,
      ).toBeInstanceOf(Date);
    });

    it('publishes again a job that was never started', async () => {
      const { job } = await submit();
      bus.clear();

      await jobs.sweep(new Date(Date.now() + 10 * MINUTE));
      expect(bus.on(QUEUES.JOBS).map((message) => message.jobId)).not.toContain(
        job.id,
      );

      await jobs.sweep(new Date(Date.now() + 31 * MINUTE));
      expect(bus.on(QUEUES.JOBS).map((message) => message.jobId)).toContain(
        job.id,
      );
    });

    it('refuses a submission that cannot run', async () => {
      await expect(
        submissions.create('invalid', {
          exerciseId: ids.exercise,
          sourceSnapshot: [{ path: '../main.py', content: '' }],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(
        await db
          .getRepository(SubmissionEntity)
          .countBy({ learnerReference: 'invalid' }),
      ).toBe(0);
    });
  });

  describe('results', () => {
    it('marks the job and submission running with a lease', async () => {
      const { submissionId, job } = await submit();
      const before = Date.now();

      await started(job, 120_000);

      const running = await db
        .getRepository(ExecutionJobEntity)
        .findOneByOrFail({ id: job.id });
      expect(running.status).toBe('running');
      expect(running.leaseExpiresAt!.getTime()).toBeGreaterThanOrEqual(
        before + 119_000,
      );
      expect((await submission(submissionId)).status).toBe('running');
    });

    it('caps the lease a worker asks for', async () => {
      const { job } = await submit();
      jobs = executionJobsService(db, bus, { maxLeaseMs: 60_000 });

      await started(job, 10 * 60 * MINUTE);

      const running = await db
        .getRepository(ExecutionJobEntity)
        .findOneByOrFail({ id: job.id });
      expect(running.leaseExpiresAt!.getTime()).toBeLessThanOrEqual(
        Date.now() + 60_000,
      );
    });

    it('stores the runs once and asks the provider to discard its copies', async () => {
      const { submissionId, job } = await submit();
      await started(job);

      await completed(job);
      await completed(job);

      const runs = await db.getRepository(ExecutionRunEntity).find({
        where: { executionJobId: job.id },
        order: { position: 'ASC' },
      });
      expect(runs).toMatchObject([
        {
          position: 0,
          status: ExecutionRunStatus.COMPLETED,
          compilationStatus: CompilationStatus.NOT_REQUIRED,
          outputTruncated: false,
          stdout: '0\n',
          providerReference: 'tok-1',
        },
        { position: 1, outputTruncated: true, providerReference: 'tok-2' },
      ]);
      expect(
        await db
          .getRepository(ExecutionJobEntity)
          .findOneByOrFail({ id: job.id }),
      ).toMatchObject({ status: 'succeeded', leaseExpiresAt: null });
      expect((await submission(submissionId)).status).toBe('executed');
      expect(
        bus.published.filter((entry) => entry.queue === QUEUES.CLEANUP),
      ).toEqual([
        {
          queue: QUEUES.CLEANUP,
          message: {
            version: 1,
            provider: 'judge0',
            references: ['tok-1', 'tok-2'],
          },
          options: { messageId: `${submissionId}:1:cleanup` },
        },
      ]);
    });

    it('accepts a result whose start message was lost', async () => {
      const { submissionId, job } = await submit();

      await completed(job, ['tok-9']);

      expect((await submission(submissionId)).status).toBe('executed');
      const finished = await db
        .getRepository(ExecutionJobEntity)
        .findOneByOrFail({ id: job.id });
      expect(finished.startedAt).toBeInstanceOf(Date);
      expect(finished.status).toBe(ExecutionJobStatus.SUCCEEDED);
    });

    it('ignores a start message that arrives after the result', async () => {
      const { job } = await submit();
      await completed(job, ['tok-10']);
      const finished = await db
        .getRepository(ExecutionJobEntity)
        .findOneByOrFail({ id: job.id });

      await started(job);

      await expect(
        db.getRepository(ExecutionJobEntity).findOneByOrFail({ id: job.id }),
      ).resolves.toMatchObject({
        status: ExecutionJobStatus.SUCCEEDED,
        startedAt: finished.startedAt,
        leaseExpiresAt: null,
      });
    });

    it('still saves the result when the cleanup request cannot be sent', async () => {
      const { submissionId, job } = await submit();
      bus.failPublishing = true;

      await expect(completed(job)).resolves.toBe(submissionId);
      expect((await submission(submissionId)).status).toBe('executed');
    });

    it('ignores results from an earlier attempt', async () => {
      const { submissionId, job } = await submit();
      await failed(job, true);
      const [, retry] = await jobsOf(submissionId);

      await completed(job);

      expect(retry).toMatchObject({ attempt: 2, status: 'queued' });
      expect(
        await db
          .getRepository(ExecutionRunEntity)
          .countBy({ executionJobId: job.id }),
      ).toBe(0);
      expect((await submission(submissionId)).status).toBe('queued');
    });

    it('ignores a result that does not carry the job correlation id', async () => {
      const { submissionId, job } = await submit();
      await started(job);

      expect(
        await completed({ ...job, correlationId: randomUUID() }),
      ).toBeNull();

      expect(
        await db
          .getRepository(ExecutionRunEntity)
          .countBy({ executionJobId: job.id }),
      ).toBe(0);
      expect(
        await db
          .getRepository(ExecutionJobEntity)
          .findOneByOrFail({ id: job.id }),
      ).toMatchObject({ status: 'running' });
      expect((await submission(submissionId)).status).toBe('running');
    });
  });

  describe('failures', () => {
    it('retries an infrastructure failure with a growing delay', async () => {
      const { submissionId, job } = await submit();
      await started(job);

      await failed(job, true);

      const [first, second] = await jobsOf(submissionId);
      expect(first).toMatchObject({
        status: 'failed',
        failureReason: 'provider_error',
        errorMessage: 'Judge0 is unreachable',
      });
      expect(second).toMatchObject({
        status: 'queued',
        attempt: 2,
        idempotencyKey: `${submissionId}:2`,
        dispatchedAt: null,
      });
      expect(second.availableAt.getTime()).toBeGreaterThan(Date.now() + 10_000);
      expect((await submission(submissionId)).status).toBe('queued');

      bus.clear();
      await jobs.sweep();
      expect(bus.on(QUEUES.JOBS).map((message) => message.jobId)).not.toContain(
        second.id,
      );

      await jobs.sweep(new Date(Date.now() + MINUTE));
      expect(bus.on(QUEUES.JOBS)).toContainEqual(
        expect.objectContaining({ jobId: second.id, attempt: 2 }),
      );
    });

    it('fails the submission once its retries are used up, without grading it', async () => {
      const { submissionId, job } = await submit();

      await failed(job, true);
      const [, second] = await jobsOf(submissionId);
      await failed(second, true);
      const [, , third] = await jobsOf(submissionId);
      await failed(third, true);

      expect(await jobsOf(submissionId)).toHaveLength(3);
      expect(await submission(submissionId)).toMatchObject({
        status: 'failed',
        failureReason: 'provider_error',
        score: null,
        passed: null,
      });
    });

    it('fails the submission at once when the failure is permanent', async () => {
      const { submissionId, job } = await submit();

      await failed(job, false);

      expect(await jobsOf(submissionId)).toHaveLength(1);
      expect((await submission(submissionId)).status).toBe('failed');
    });

    it('times out a job whose worker went silent and retries it', async () => {
      const { submissionId, job } = await submit();
      await started(job, 1000);

      const swept = await jobs.sweep(new Date(Date.now() + 2000));

      expect(swept.timedOut).toBeGreaterThanOrEqual(1);
      const [first, second] = await jobsOf(submissionId);
      expect(first).toMatchObject({
        status: 'timed_out',
        failureReason: 'infrastructure_timeout',
      });
      expect(second).toMatchObject({ status: 'queued', attempt: 2 });
      expect((await submission(submissionId)).status).toBe('queued');
    });

    it('times out a silent job once when several instances sweep at the same time', async () => {
      const { submissionId, job } = await submit();
      await started(job, 1000);
      const later = new Date(Date.now() + 2000);

      await Promise.all([
        jobs.sweep(later),
        jobs.sweep(later),
        jobs.sweep(later),
      ]);

      const attempts = await jobsOf(submissionId);
      expect(
        attempts.map((attempt) => [attempt.attempt, attempt.status]),
      ).toEqual([
        [1, 'timed_out'],
        [2, 'queued'],
      ]);
      expect((await submission(submissionId)).status).toBe('queued');
    });

    it('ignores a result that arrives after the lease expired', async () => {
      const { submissionId, job } = await submit();
      await started(job, 1000);
      await jobs.sweep(new Date(Date.now() + 2000));

      await completed(job);

      expect(
        await db
          .getRepository(ExecutionRunEntity)
          .countBy({ executionJobId: job.id }),
      ).toBe(0);
      expect((await submission(submissionId)).status).toBe('queued');
    });

    it('rejects a malformed result', async () => {
      await expect(jobs.handleResult({ type: 'completed' })).rejects.toThrow(
        'Invalid message',
      );
    });
  });

  describe('purging old output', () => {
    const DAY_MS = 86_400_000;

    const finished = async (
      status: string,
      completedDaysAgo: number,
      learner = 'purged',
    ) => {
      const { submissionId, job } = await submit(learner);
      await started(job);
      await completed(job);
      await db.query(`UPDATE submissions SET status = $2 WHERE id = $1`, [
        submissionId,
        status,
      ]);
      await db.query(
        `UPDATE execution_jobs SET completed_at = now() - make_interval(days => $2) WHERE id = $1`,
        [job.id, completedDaysAgo],
      );
      return job.id;
    };

    const runsOf = (jobId: string) =>
      db.getRepository(ExecutionRunEntity).find({
        where: { executionJobId: jobId },
        order: { position: 'ASC' },
      });

    const purgedAt = async (jobId: string) =>
      (
        await db
          .getRepository(ExecutionJobEntity)
          .findOneByOrFail({ id: jobId })
      ).outputPurgedAt;

    it('clears the output of finished submissions past the retention period', async () => {
      const jobId = await finished('accepted', 31);

      expect(await jobs.purgeOutput()).toBeGreaterThanOrEqual(1);

      const runs = await runsOf(jobId);
      expect(runs).toHaveLength(2);
      for (const run of runs) {
        expect(run).toMatchObject({
          stdout: null,
          stderr: null,
          compileOutput: null,
          errorDetails: null,
        });
        expect(run.status).toBeDefined();
        expect(run.timeMs).not.toBeNull();
      }
      expect(await purgedAt(jobId)).toBeInstanceOf(Date);
    });

    it('keeps recent output and the output of submissions still in progress', async () => {
      const recent = await finished('rejected', 29);
      const inReview = await finished('awaiting_review', 60);
      const assessing = await finished('assessing', 60);

      await jobs.purgeOutput();

      for (const jobId of [recent, inReview, assessing]) {
        expect(await purgedAt(jobId)).toBeNull();
        expect((await runsOf(jobId))[0].stdout).toBe('0\n');
      }
    });

    it('follows the configured retention period', async () => {
      const jobId = await finished('failed', 8);

      await executionJobsService(db, bus, {
        outputRetentionMs: 7 * DAY_MS,
      }).purgeOutput();

      expect(await purgedAt(jobId)).toBeInstanceOf(Date);
    });

    it('works through every due job in batches', async () => {
      const due = [
        await finished('accepted', 40, 'batched'),
        await finished('cancelled', 41, 'batched'),
        await finished('rejected', 42, 'batched'),
      ];

      const purged = await executionJobsService(db, bus, {
        purgeBatchSize: 1,
      }).purgeOutput();

      expect(purged).toBeGreaterThanOrEqual(3);
      for (const jobId of due) {
        expect(await purgedAt(jobId)).toBeInstanceOf(Date);
      }
      expect(await jobs.purgeOutput()).toBe(0);
    });

    it('purges each job once when several instances run at the same time', async () => {
      const due = await Promise.all(
        Array.from({ length: 4 }, (_, i) =>
          finished('accepted', 50, `parallel-${i}`),
        ),
      );

      const counts = await Promise.all(
        Array.from({ length: 3 }, () =>
          executionJobsService(db, bus, { purgeBatchSize: 2 }).purgeOutput(),
        ),
      );

      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(4);
      for (const jobId of due) {
        expect(await purgedAt(jobId)).toBeInstanceOf(Date);
      }
    });
  });
});
