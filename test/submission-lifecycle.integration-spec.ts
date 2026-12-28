import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentFailureReason,
  ExecutionJobStatus,
  ExecutionRunStatus,
  ExerciseProgressStatus,
  ReviewStatus,
  SubmissionFailureReason,
  SubmissionStatus,
  TestCaseResultStatus,
  TestFailureReason,
} from '@/common/constants.common';
import {
  AssessmentResultEntity,
  TestCaseResultEntity,
} from '@/database/models/assessment.models';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import { ExerciseProgressEntity } from '@/database/models/progress.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import {
  EXCHANGES,
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ExecutionJobsService } from '@/modules/execution-jobs/execution-jobs.service';
import { SubmissionLifecycleService } from '@/modules/submission-lifecycle/submission-lifecycle.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  executionJobsService,
  reviewsService,
  submissionLifecycleService,
  submissionsService,
} from './support/services';

const reverse = 'print(input()[::-1])';
const reversed = (stdin: string | null) =>
  `${[...(stdin ?? '')].reverse().join('')}\n`;

describe('submission lifecycle', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let submissions: SubmissionsService;
  let lifecycle: SubmissionLifecycleService;
  let jobs: ExecutionJobsService;
  const ids: Record<string, string> = {};
  let learners = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const profile = async (name: string, columns = '', values = '') => {
    const id = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison, passing_percentage${columns})
       VALUES ($1, 'output_match', '{"mode": "trimmed", "caseSensitive": true}', 50${values})`,
      [name],
    );
    for (const [position, input] of ['abc', 'hello'].entries()) {
      await insert(
        `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position, is_hidden)
         VALUES ($1, $2, 'output', $3, $4, $5, $6)`,
        [id, input, input, reversed(input).trim(), position, position === 1],
      );
    }
    return id;
  };

  const exercise = async (profileId: string, retries = 0) => {
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ($1, 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000, $2)`,
      [`Python ${++learners}`, retries],
    );
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id, max_score)
       VALUES ($1, 'Reverse', 'beginner', 'published', $2, 10)`,
      [ids.module, profileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, python],
    );
    return exerciseId;
  };

  const submit = async (
    exerciseId: string,
    learner = `learner-${++learners}`,
  ) => {
    const { id } = await submissions.create(learner, {
      exerciseId,
      sourceSnapshot: [{ path: 'main.py', content: reverse }],
    });
    return { id, learner };
  };

  const latestJob = (submissionId: string) =>
    db.getRepository(ExecutionJobEntity).findOneOrFail({
      where: { submissionId },
      order: { attempt: 'DESC' },
    });

  const jobMessage = async (submissionId: string) => {
    const job = await latestJob(submissionId);
    const message = bus
      .on(QUEUES.JOBS)
      .findLast(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;
    return { job, message };
  };

  const completion = async (
    submissionId: string,
    stdout: (stdin: string | null) => string = reversed,
    options: { only?: number; timeBudgetExhausted?: boolean } = {},
  ) => {
    const { job, message } = await jobMessage(submissionId);
    const runs = message.runs.slice(0, options.only ?? message.runs.length);

    return {
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      timeBudgetExhausted: options.timeBudgetExhausted,
      runs: runs.map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({ stdout: stdout(run.stdin) }),
          outputTruncated: false,
        },
      })),
    };
  };

  const complete = async (
    submissionId: string,
    stdout?: (stdin: string | null) => string,
    options?: { only?: number; timeBudgetExhausted?: boolean },
  ) => {
    const body = await completion(submissionId, stdout, options);
    await lifecycle.handleExecutionResult(body);
    return body;
  };

  const submission = (id: string) =>
    db.getRepository(SubmissionEntity).findOneByOrFail({ id });

  const progress = (learnerReference: string, exerciseId: string) =>
    db
      .getRepository(ExerciseProgressEntity)
      .findOneByOrFail({ learnerReference, exerciseId });

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);

    ids.automatic = await profile('Automatic');
    ids.reviewed = await profile(
      'Reviewed',
      ', requires_manual_review',
      ', true',
    );
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    submissions = submissionsService(db, bus);
    lifecycle = submissionLifecycleService(db, bus);
    jobs = executionJobsService(db, bus);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('grading', () => {
    it('accepts a passing submission and records the learner progress', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id, learner } = await submit(exerciseId);

      await complete(id);

      const graded = await submission(id);
      expect(graded).toMatchObject({
        status: SubmissionStatus.ACCEPTED,
        score: 10,
        maxScore: 10,
        passed: true,
        failureReason: null,
      });
      expect(graded.completedAt).toBeInstanceOf(Date);
      await expect(
        db
          .getRepository(AssessmentResultEntity)
          .findOneByOrFail({ id: graded.currentAssessmentResultId! }),
      ).resolves.toMatchObject({ submissionId: id, score: 10 });

      const learnerProgress = await progress(learner, exerciseId);
      expect(learnerProgress).toMatchObject({
        status: ExerciseProgressStatus.PASSED,
        bestScore: 10,
        bestSubmissionId: id,
      });
      expect(learnerProgress.passedAt).toBeInstanceOf(Date);
    });

    it('rejects a failing submission and keeps the best score', async () => {
      const exerciseId = await exercise(ids.automatic);
      const first = await submit(exerciseId);
      await complete(first.id);

      const second = await submit(exerciseId, first.learner);
      await complete(second.id, () => 'wrong\n');

      await expect(submission(second.id)).resolves.toMatchObject({
        status: SubmissionStatus.REJECTED,
        score: 0,
        passed: false,
      });
      await expect(progress(first.learner, exerciseId)).resolves.toMatchObject({
        status: ExerciseProgressStatus.PASSED,
        bestScore: 10,
        bestSubmissionId: first.id,
        attempts: 2,
      });
    });

    it('raises the best score with a better attempt', async () => {
      const exerciseId = await exercise(ids.automatic);
      const first = await submit(exerciseId);
      await complete(first.id, (stdin) =>
        stdin === 'abc' ? 'cba\n' : 'wrong\n',
      );

      await expect(progress(first.learner, exerciseId)).resolves.toMatchObject({
        status: ExerciseProgressStatus.PASSED,
        bestScore: 5,
      });

      const second = await submit(exerciseId, first.learner);
      await complete(second.id);

      await expect(progress(first.learner, exerciseId)).resolves.toMatchObject({
        bestScore: 10,
        bestSubmissionId: second.id,
      });
    });

    it('waits for a reviewer and grades once the review is done', async () => {
      const exerciseId = await exercise(ids.reviewed);
      const { id, learner } = await submit(exerciseId);

      await complete(id);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.AWAITING_REVIEW,
        score: null,
        maxScore: 10,
      });
      const review = await db
        .getRepository(ManualReviewEntity)
        .findOneByOrFail({ submissionId: id });
      expect(review.status).toBe(ReviewStatus.PENDING);

      await reviewsService(db).complete(review.id, 'reviewer', {
        awardedScore: 8,
      });

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.ACCEPTED,
        score: 8,
        passed: true,
      });
      await expect(progress(learner, exerciseId)).resolves.toMatchObject({
        status: ExerciseProgressStatus.PASSED,
        bestScore: 8,
        bestSubmissionId: id,
      });
    });

    it('grades a repeated result only once', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id } = await submit(exerciseId);

      const body = await complete(id);
      await lifecycle.handleExecutionResult(body);

      await expect(
        db.getRepository(AssessmentResultEntity).countBy({ submissionId: id }),
      ).resolves.toBe(1);
      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.ACCEPTED,
      });
    });
  });

  describe('timeout', () => {
    it('passes the assessment timeout to the worker', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id } = await submit(exerciseId);

      const { message } = await jobMessage(id);

      expect(message.timeBudgetMs).toBe(60000);
    });

    it('fails the tests that never ran once the time ran out, and scores the rest', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id } = await submit(exerciseId);

      await complete(id, reversed, { only: 1, timeBudgetExhausted: true });

      const graded = await submission(id);
      expect(graded).toMatchObject({
        status: SubmissionStatus.ACCEPTED,
        score: 5,
        passed: true,
      });
      await expect(
        db
          .getRepository(AssessmentResultEntity)
          .findOneByOrFail({ id: graded.currentAssessmentResultId! }),
      ).resolves.toMatchObject({
        failureReason: AssessmentFailureReason.ASSESSMENT_TIMEOUT,
        passedTests: 1,
        failedTests: 1,
      });
      const tests = await db.getRepository(TestCaseResultEntity).find({
        where: { assessmentResultId: graded.currentAssessmentResultId! },
        order: { position: 'ASC' },
      });
      expect(tests[1]).toMatchObject({
        status: TestCaseResultStatus.FAILED,
        failureReason: TestFailureReason.TIME_LIMIT_EXCEEDED,
        message: 'Not run because the assessment ran out of time',
      });
    });
  });

  describe('platform failures', () => {
    it('runs the submission again after a lost run, then grades it', async () => {
      const exerciseId = await exercise(ids.automatic, 1);
      const { id } = await submit(exerciseId);

      await complete(id, reversed, { only: 1 });

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.QUEUED,
        score: null,
      });
      const retry = await latestJob(id);
      expect(retry).toMatchObject({
        attempt: 2,
        status: ExecutionJobStatus.QUEUED,
      });
      expect(retry.availableAt.getTime()).toBeGreaterThan(Date.now());
      expect(bus.on(QUEUES.JOBS)).toHaveLength(1);
      await jobs.sweep(new Date(Date.now() + 3_600_000));

      await complete(id);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.ACCEPTED,
        score: 10,
      });
      await expect(
        db.getRepository(AssessmentResultEntity).countBy({ submissionId: id }),
      ).resolves.toBe(2);
    });

    it('fails without a score once retries run out', async () => {
      const exerciseId = await exercise(ids.automatic, 0);
      const { id } = await submit(exerciseId);

      await complete(id, reversed, { only: 1 });

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.FAILED,
        failureReason: SubmissionFailureReason.PROVIDER_ERROR,
        score: null,
        passed: null,
      });
    });

    it('fails with an assessment error when the assessment cannot be evaluated', async () => {
      const exerciseId = await exercise(await profile('Broken'));
      const { id } = await submit(exerciseId);
      await db.query(
        `UPDATE assessment_profile_versions
         SET snapshot = jsonb_set(snapshot, '{testCases}', '[]')
         WHERE id = (SELECT assessment_profile_version_id FROM submissions WHERE id = $1)`,
        [id],
      );

      await complete(id);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.FAILED,
        failureReason: SubmissionFailureReason.ASSESSMENT_ERROR,
      });
    });

    it('resumes a submission left executed', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id } = await submit(exerciseId);
      await jobs.handleResult(await completion(id));
      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.EXECUTED,
      });

      await lifecycle.sweep();
      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.EXECUTED,
      });
      await db.query(
        `UPDATE submissions SET updated_at = now() - interval '5 minutes' WHERE id = $1`,
        [id],
      );
      await lifecycle.sweep();

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.ACCEPTED,
      });
    });
  });

  describe('overlapping sweeps', () => {
    it('assesses a stale submission once when several instances sweep at the same time', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id } = await submit(exerciseId);
      await jobs.handleResult(await completion(id));
      await db.query(
        `UPDATE submissions SET updated_at = now() - interval '5 minutes' WHERE id = $1`,
        [id],
      );

      await Promise.all([
        lifecycle.sweep(),
        lifecycle.sweep(),
        lifecycle.sweep(),
      ]);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.ACCEPTED,
      });
      await expect(
        db.getRepository(AssessmentResultEntity).countBy({ submissionId: id }),
      ).resolves.toBe(1);
    });
  });

  describe('cancellation', () => {
    it('still cancels when the cancellation cannot be announced', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id, learner } = await submit(exerciseId);
      bus.failPublishing = true;

      await expect(submissions.cancel(learner, id)).resolves.toMatchObject({
        status: SubmissionStatus.CANCELLED,
      });
    });

    it('cancels a queued submission and ignores its late result', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id, learner } = await submit(exerciseId);

      await expect(submissions.cancel(learner, id)).resolves.toEqual({
        id,
        status: SubmissionStatus.CANCELLED,
      });
      const job = await latestJob(id);
      expect(job.status).toBe(ExecutionJobStatus.CANCELLED);
      expect(bus.on(EXCHANGES.CANCELLATIONS)).toEqual([
        { version: MESSAGE_VERSION, jobId: job.id },
      ]);

      await complete(id);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.CANCELLED,
        score: null,
      });
      await expect(
        db.getRepository(AssessmentResultEntity).countBy({ submissionId: id }),
      ).resolves.toBe(0);
    });

    it('cancels a running submission', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id, learner } = await submit(exerciseId);
      const { job } = await jobMessage(id);
      await lifecycle.handleExecutionResult({
        version: MESSAGE_VERSION,
        jobId: job.id,
        attempt: job.attempt,
        correlationId: job.correlationId,
        workerId: 'worker',
        type: 'started',
        startedAt: new Date().toISOString(),
        leaseMs: 60_000,
      });

      await submissions.cancel(learner, id);

      await expect(submission(id)).resolves.toMatchObject({
        status: SubmissionStatus.CANCELLED,
      });
      expect(bus.on(EXCHANGES.CANCELLATIONS)).toEqual([
        { version: MESSAGE_VERSION, jobId: job.id },
      ]);
    });

    it('refuses to cancel a graded submission or someone else’s', async () => {
      const exerciseId = await exercise(ids.automatic);
      const { id, learner } = await submit(exerciseId);
      await complete(id);

      await expect(submissions.cancel(learner, id)).rejects.toThrow(
        new ConflictException(
          'A accepted submission can no longer be cancelled',
        ),
      );
      await expect(submissions.cancel('someone-else', id)).rejects.toThrow(
        NotFoundException,
      );
      expect(bus.on(EXCHANGES.CANCELLATIONS)).toEqual([]);
    });
  });

  it('rejects a submission whose runs crashed', async () => {
    const exerciseId = await exercise(ids.automatic);
    const { id } = await submit(exerciseId);
    const { job, message } = await jobMessage(id);

    await lifecycle.handleExecutionResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: message.runs.map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({ status: ExecutionRunStatus.RUNTIME_ERROR }),
          outputTruncated: false,
        },
      })),
    });

    await expect(submission(id)).resolves.toMatchObject({
      status: SubmissionStatus.REJECTED,
      score: 0,
    });
  });
});
