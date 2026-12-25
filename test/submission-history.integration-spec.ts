import { NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentStatus,
  ExerciseProgressStatus,
  SubmissionContext,
  SubmissionFailureReason,
  SubmissionStatus,
} from '@/common/constants.common';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ProgressService } from '@/modules/progress/progress.service';
import { SubmissionLifecycleService } from '@/modules/submission-lifecycle/submission-lifecycle.service';
import { SubmissionHistoryService } from '@/modules/submissions/submission-history.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  executionJobsService,
  progressService,
  reviewsService,
  submissionHistoryService,
  submissionLifecycleService,
  submissionsService,
} from './support/services';

const reversed = (stdin: string | null) =>
  `${[...(stdin ?? '')].reverse().join('')}\n`;
const wrong = () => 'wrong\n';

describe('submission history', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let submissions: SubmissionsService;
  let lifecycle: SubmissionLifecycleService;
  let history: SubmissionHistoryService;
  let progress: ProgressService;
  const ids: Record<string, string> = {};
  let counter = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const profile = async (name: string, columns = '', values = '') => {
    const id = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison, passing_percentage, feedback_visibility${columns})
       VALUES ($1, 'output_match', '{"mode": "trimmed", "caseSensitive": true}', 50, 'detailed'${values})`,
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
      [`Python ${++counter}`, retries],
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

  const submit = async (learner: string, exerciseId: string) => {
    const { id } = await submissions.create(learner, {
      exerciseId,
      sourceSnapshot: [{ path: 'main.py', content: 'print(input()[::-1])' }],
    });
    return id;
  };

  const complete = async (
    submissionId: string,
    stdout: (stdin: string | null) => string = reversed,
    options: { only?: number; stderr?: string } = {},
  ) => {
    const job = await db.getRepository(ExecutionJobEntity).findOneOrFail({
      where: { submissionId },
      order: { attempt: 'DESC' },
    });
    const message = bus
      .on(QUEUES.JOBS)
      .findLast(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;

    await lifecycle.handleExecutionResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: message.runs.slice(0, options.only).map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({
            stdout: stdout(run.stdin),
            stderr: options.stderr ?? null,
          }),
          outputTruncated: false,
        },
      })),
    });
  };

  const attempt = async (
    learner: string,
    exerciseId: string,
    stdout?: (stdin: string | null) => string,
  ) => {
    const id = await submit(learner, exerciseId);
    await complete(id, stdout);
    return id;
  };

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
    history = submissionHistoryService(db);
    progress = progressService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('attempts', () => {
    const learner = 'historian';

    beforeAll(async () => {
      bus = new InMemoryMessageBus();
      submissions = submissionsService(db, bus);
      lifecycle = submissionLifecycleService(db, bus);

      ids.exercise = await exercise(ids.automatic);
      ids.other = await exercise(ids.automatic);
      ids.first = await attempt(learner, ids.exercise, wrong);
      ids.second = await attempt(learner, ids.exercise);
      ids.third = await attempt(learner, ids.exercise, (stdin) =>
        stdin === 'abc' ? 'cba\n' : 'wrong\n',
      );
      ids.elsewhere = await attempt(learner, ids.other);
      ids.someoneElse = await attempt('someone-else', ids.exercise);

      for (const [id, day] of [
        [ids.first, '2026-06-01'],
        [ids.second, '2026-06-02'],
        [ids.third, '2026-06-03'],
        [ids.elsewhere, '2026-06-04'],
      ]) {
        await db.query(
          `UPDATE submissions SET submitted_at = $2 WHERE id = $1`,
          [id, `${day}T12:00:00Z`],
        );
      }
    });

    const list = (query: Record<string, unknown> = {}) =>
      history.findAll(learner, { page: 1, limit: 20, ...query });

    it("lists a learner's attempts at an exercise, newest first", async () => {
      const { items, meta } = await list({ exerciseId: ids.exercise });

      expect(meta.total).toBe(3);
      expect(
        items.map(({ id, attemptNumber, status, score, passed }) => ({
          id,
          attemptNumber,
          status,
          score,
          passed,
        })),
      ).toEqual([
        {
          id: ids.third,
          attemptNumber: 3,
          status: SubmissionStatus.ACCEPTED,
          score: 5,
          passed: true,
        },
        {
          id: ids.second,
          attemptNumber: 2,
          status: SubmissionStatus.ACCEPTED,
          score: 10,
          passed: true,
        },
        {
          id: ids.first,
          attemptNumber: 1,
          status: SubmissionStatus.REJECTED,
          score: 0,
          passed: false,
        },
      ]);
      expect(items[0].executionProfile).toMatchObject({ language: 'python' });
      expect(items[0].exercise).toEqual({
        id: ids.exercise,
        title: 'Reverse',
      });
      const served = JSON.parse(JSON.stringify(items[0])) as object;
      expect(served).not.toHaveProperty('learnerReference');
      expect(served).not.toHaveProperty('sourceSnapshot');
    });

    it('filters by outcome, status, context and submission date', async () => {
      await expect(list({ passed: false })).resolves.toMatchObject({
        items: [{ id: ids.first }],
      });
      await expect(
        list({ status: SubmissionStatus.ACCEPTED, exerciseId: ids.exercise }),
      ).resolves.toMatchObject({ meta: { total: 2 } });
      await expect(
        list({ context: SubmissionContext.CONTEST }),
      ).resolves.toMatchObject({ meta: { total: 0 } });

      const { items } = await list({
        from: '2026-06-02T00:00:00Z',
        to: '2026-06-04T00:00:00Z',
      });
      expect(items.map(({ id }) => id)).toEqual([ids.third, ids.second]);
    });

    it('never lists another learner’s attempts', async () => {
      const { items } = await list();

      expect(items.map(({ id }) => id)).not.toContain(ids.someoneElse);
      expect(items).toHaveLength(4);
    });

    it('summarises the learner’s progress on an exercise', async () => {
      await expect(
        progress.exerciseProgress(learner, ids.exercise),
      ).resolves.toMatchObject({
        exerciseId: ids.exercise,
        status: ExerciseProgressStatus.PASSED,
        attempts: 3,
        bestScore: 10,
        maxScore: 10,
        bestSubmissionId: ids.second,
      });
    });

    it('summarises an exercise the learner has not tried', async () => {
      await expect(
        progress.exerciseProgress('newcomer', ids.exercise),
      ).resolves.toEqual({
        exerciseId: ids.exercise,
        status: null,
        attempts: 0,
        bestScore: null,
        maxScore: 10,
        bestSubmissionId: null,
        lastAttemptedAt: null,
        passedAt: null,
      });
      await expect(
        progress.exerciseProgress(
          learner,
          '00000000-0000-4000-8000-000000000000',
        ),
      ).rejects.toThrow(new NotFoundException('Exercise not found'));
    });
  });

  describe('results', () => {
    const learner = 'retrier';

    beforeAll(async () => {
      bus = new InMemoryMessageBus();
      submissions = submissionsService(db, bus);
      lifecycle = submissionLifecycleService(db, bus);

      ids.retried = await submit(learner, await exercise(ids.automatic, 1));
      await complete(ids.retried, reversed, { only: 1, stderr: 'first run' });
      const retry = await db
        .getRepository(ExecutionJobEntity)
        .findOneByOrFail({ submissionId: ids.retried, attempt: 2 });
      await executionJobsService(db, bus).dispatch(retry);
      await complete(ids.retried, reversed, { stderr: 'second run' });
    });

    it('lists every assessment of a submission in order', async () => {
      const results = await history.results(learner, ids.retried);

      expect(results).toEqual([
        expect.objectContaining({
          current: false,
          executionAttempt: 1,
          status: AssessmentStatus.ERROR,
          score: null,
          passed: null,
          message: expect.stringContaining('does not count against you'),
        }),
        expect.objectContaining({
          current: true,
          executionAttempt: 2,
          status: AssessmentStatus.COMPLETED,
          score: 10,
          maxScore: 10,
          passed: true,
        }),
      ]);
    });

    it('shows a past result with the execution it assessed', async () => {
      const [first, second] = await history.results(learner, ids.retried);

      const past = await history.result(learner, ids.retried, first.id);
      const current = await history.result(learner, ids.retried, second.id);

      expect(past).toMatchObject({
        status: AssessmentStatus.ERROR,
        tests: { total: 2, passed: 1, errored: 1 },
      });
      expect(past!.testCases![0].stderr).toBe('first run');
      expect(current!.testCases![0].stderr).toBe('second run');
    });

    it('never reveals hidden test content in a past result', async () => {
      const [first] = await history.results(learner, ids.retried);
      const past = await history.result(learner, ids.retried, first.id);
      const serialised = JSON.stringify(past);

      expect(past!.testCases![1]).toEqual({
        position: 1,
        title: null,
        isHidden: true,
        status: expect.any(String),
        failureReason: expect.any(String),
        marksAwarded: null,
        maxMarks: 5,
        message: expect.any(String),
      });
      expect(serialised).not.toContain('olleh');
      expect(serialised).not.toContain('hello');
    });

    it('refuses results of another learner or another submission', async () => {
      const [first] = await history.results(learner, ids.retried);
      const elsewhere = await attempt(learner, ids.exercise);

      await expect(history.results('intruder', ids.retried)).rejects.toThrow(
        new NotFoundException('Submission not found'),
      );
      await expect(
        history.result('intruder', ids.retried, first.id),
      ).rejects.toThrow(new NotFoundException('Submission not found'));
      await expect(
        history.result(learner, elsewhere, first.id),
      ).rejects.toThrow(new NotFoundException('Assessment result not found'));
    });

    it('hides a provisional score until the review is done', async () => {
      const id = await attempt('reviewed', await exercise(ids.reviewed));

      await expect(history.results('reviewed', id)).resolves.toEqual([
        expect.objectContaining({
          status: AssessmentStatus.AWAITING_REVIEW,
          score: null,
          passed: null,
        }),
      ]);

      const review = await db
        .getRepository(ManualReviewEntity)
        .findOneByOrFail({ submissionId: id });
      await reviewsService(db).complete(review.id, 'reviewer', {
        awardedScore: 7,
        comments: 'Neat',
      });

      await expect(history.results('reviewed', id)).resolves.toEqual([
        expect.objectContaining({
          current: true,
          status: AssessmentStatus.COMPLETED,
          score: 7,
          passed: true,
          feedback: 'Neat',
        }),
      ]);
    });
  });

  describe('academy', () => {
    beforeAll(async () => {
      bus = new InMemoryMessageBus();
      submissions = submissionsService(db, bus);
      lifecycle = submissionLifecycleService(db, bus);

      ids.academyExercise = await exercise(ids.reviewed);
      ids.pendingReview = await attempt('learner-a', ids.academyExercise);
      ids.failed = await submit('learner-b', ids.academyExercise);
      await complete(ids.failed, reversed, { only: 1 });
    });

    const list = (query: Record<string, unknown> = {}) =>
      history.findAnyone({
        page: 1,
        limit: 20,
        exerciseId: ids.academyExercise,
        ...query,
      });

    it("lists every learner's submissions, or one learner's", async () => {
      const all = await list();
      expect(all.items.map(({ learnerReference }) => learnerReference)).toEqual(
        ['learner-b', 'learner-a'],
      );
      expect(all.items[0]).toMatchObject({
        exercise: { id: ids.academyExercise, title: 'Reverse' },
        status: SubmissionStatus.FAILED,
        failureReason: SubmissionFailureReason.PROVIDER_ERROR,
      });

      await expect(
        list({ learnerReference: 'learner-a' }),
      ).resolves.toMatchObject({
        meta: { total: 1 },
        items: [{ id: ids.pendingReview }],
      });
    });

    it('shows a submission with its source and full assessment history', async () => {
      const view = await history.reviewerView(ids.pendingReview);

      expect(view).toMatchObject({
        learnerReference: 'learner-a',
        status: SubmissionStatus.AWAITING_REVIEW,
        sourceSnapshot: [{ path: 'main.py' }],
        results: [
          {
            current: true,
            status: AssessmentStatus.AWAITING_REVIEW,
            score: 10,
          },
        ],
        assessment: { score: 10 },
      });
      expect(view.assessment!.testCases![1]).toMatchObject({
        isHidden: true,
        title: 'hello',
        input: 'hello',
        expected: 'olleh',
      });
    });

    it('shows a past result in full', async () => {
      const [result] = (await history.reviewerView(ids.failed)).results;

      await expect(
        history.reviewerResult(ids.failed, result.id),
      ).resolves.toMatchObject({
        status: AssessmentStatus.ERROR,
        testCases: [{ input: 'abc' }, { input: 'hello', isHidden: true }],
      });
      await expect(
        history.reviewerResult(ids.pendingReview, result.id),
      ).rejects.toThrow(new NotFoundException('Assessment result not found'));
      await expect(
        history.reviewerView('00000000-0000-4000-8000-000000000000'),
      ).rejects.toThrow(new NotFoundException('Submission not found'));
    });
  });
});
