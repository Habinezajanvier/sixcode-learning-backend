import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ContestSubmissionStatus,
  SubmissionStatus,
} from '@/common/constants.common';
import { ContestSubmissionEntity } from '@/database/models/contests.models';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import { ManualReviewEntity } from '@/database/models/grading.models';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ContestParticipationService } from '@/modules/contests/contest-participation.service';
import { SubmissionLifecycleService } from '@/modules/submission-lifecycle/submission-lifecycle.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { asLearner } from './support/learners';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  contestParticipationService,
  reviewsService,
  submissionLifecycleService,
  submissionsService,
} from './support/services';

const MINUTE = 60_000;
const minutes = (count: number) => new Date(Date.now() + count * MINUTE);
const reversed = (stdin: string | null) =>
  `${[...(stdin ?? '')].reverse().join('')}\n`;
const halfRight = (stdin: string | null) =>
  stdin === 'abc' ? 'cba\n' : 'wrong\n';

describe('contest submissions', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let participation: ContestParticipationService;
  let lifecycle: SubmissionLifecycleService;
  let submissions: SubmissionsService;
  const ids: Record<string, string> = {};
  let learners = 0;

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

  const exercise = async (title: string, profileId: string) => {
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id, max_score)
       VALUES ($1, $2, 'beginner', 'published', 'contest_only', $3, 10)`,
      [ids.module, title, profileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, ids.python],
    );
    return exerciseId;
  };

  const contest = async (columns: Record<string, unknown> = {}) => {
    const values = {
      title: 'Contest',
      start_at: minutes(-60),
      end_at: minutes(120),
      status: 'active',
      ...columns,
    };
    const names = Object.keys(values);
    const contestId = await insert(
      `INSERT INTO contests (${names.join(', ')})
       VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(values),
    );
    const entry = (exerciseId: string) =>
      insert(
        `INSERT INTO contest_exercises (contest_id, exercise_id, maximum_score) VALUES ($1, $2, 100)`,
        [contestId, exerciseId],
      );
    return {
      contestId,
      automatic: await entry(ids.automatic),
      reviewed: await entry(ids.reviewed),
    };
  };

  const competitor = async (contestId: string) => {
    const learner = `competitor-${++learners}`;
    await participation.register(asLearner(learner), contestId);
    return learner;
  };

  const submit = (
    learner: string,
    contestId: string,
    contestExerciseId: string,
  ) =>
    participation.submit(asLearner(learner), contestId, {
      contestExerciseId,
      sourceSnapshot: [{ path: 'main.py', content: 'print(input()[::-1])' }],
    });

  const complete = async (
    submissionId: string,
    stdout: (stdin: string | null) => string = reversed,
    only?: number,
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
      runs: message.runs.slice(0, only).map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({ stdout: stdout(run.stdin) }),
          outputTruncated: false,
        },
      })),
    });
  };

  const entry = (id: string) =>
    db.getRepository(ContestSubmissionEntity).findOneByOrFail({ id });

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000, 0)`,
    );
    ids.automatic = await exercise('Reverse', await profile('Automatic'));
    ids.reviewed = await exercise(
      'Reviewed reverse',
      await profile('Reviewed', ', requires_manual_review', ', true'),
    );
    await insert(
      `INSERT INTO exercise_files (exercise_id, file_path, content, is_entry_point) VALUES ($1, 'main.py', '# reverse the input', true)`,
      [ids.automatic],
    );
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    participation = contestParticipationService(db, bus);
    lifecycle = submissionLifecycleService(db, bus);
    submissions = submissionsService(db, bus);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('scoring', () => {
    it('scores a graded submission out of the contest exercise maximum', async () => {
      const { contestId, automatic } = await contest();
      const learner = await competitor(contestId);
      const created = await submit(learner, contestId, automatic);

      await expect(entry(created.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.PENDING,
        score: null,
      });

      await complete(created.submissionId, halfRight);

      const scored = await entry(created.id);
      expect(scored).toMatchObject({
        status: ContestSubmissionStatus.SCORED,
        score: 50,
      });
      expect(scored.scoredAt).toBeInstanceOf(Date);
    });

    it('scores a wrong answer as zero', async () => {
      const { contestId, automatic } = await contest();
      const learner = await competitor(contestId);
      const created = await submit(learner, contestId, automatic);

      await complete(created.submissionId, () => 'wrong\n');

      await expect(entry(created.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.SCORED,
        score: 0,
      });
    });

    it('waits for a reviewer before scoring', async () => {
      const { contestId, reviewed } = await contest();
      const learner = await competitor(contestId);
      const created = await submit(learner, contestId, reviewed);

      await complete(created.submissionId);
      await expect(entry(created.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.PENDING,
        score: null,
      });

      const review = await db
        .getRepository(ManualReviewEntity)
        .findOneByOrFail({ submissionId: created.submissionId });
      await reviewsService(db).complete(review.id, 'reviewer', {
        awardedScore: 7.5,
      });

      await expect(entry(created.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.SCORED,
        score: 75,
      });
    });

    it('never scores a late submission', async () => {
      const { contestId, automatic } = await contest({ duration_minutes: 30 });
      const learner = await competitor(contestId);
      await db.query(
        `UPDATE contest_participants SET started_at = $2, deadline_at = $3 WHERE learner_reference = $1`,
        [learner, minutes(-50), minutes(-20)],
      );
      const created = await submit(learner, contestId, automatic);

      await complete(created.submissionId);

      await expect(entry(created.id)).resolves.toMatchObject({
        isLate: true,
        status: ContestSubmissionStatus.UNSCORED,
        score: null,
      });
    });
  });

  describe('platform failures and cancellations', () => {
    it('neither scores nor counts a submission the platform could not run', async () => {
      const { contestId, automatic } = await contest({ submission_limit: 1 });
      const learner = await competitor(contestId);
      const failed = await submit(learner, contestId, automatic);

      await complete(failed.submissionId, reversed, 1);

      await expect(entry(failed.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.REJECTED,
        score: null,
      });
      const retried = await submit(learner, contestId, automatic);
      expect(retried.attemptNumber).toBe(2);
      await expect(submit(learner, contestId, automatic)).rejects.toThrow(
        new BadRequestException(
          'You have reached the submission limit for this exercise',
        ),
      );
    });

    it('gives back the attempt of a cancelled submission', async () => {
      const { contestId, automatic } = await contest({ submission_limit: 1 });
      const learner = await competitor(contestId);
      const cancelled = await submit(learner, contestId, automatic);

      await submissions.cancel(learner, cancelled.submissionId);

      await expect(entry(cancelled.id)).resolves.toMatchObject({
        status: ContestSubmissionStatus.REJECTED,
      });
      await expect(
        submit(learner, contestId, automatic),
      ).resolves.toMatchObject({ attemptNumber: 2 });
    });

    it('counts submissions that are still running', async () => {
      const { contestId, automatic } = await contest({ submission_limit: 1 });
      const learner = await competitor(contestId);
      await submit(learner, contestId, automatic);

      await expect(submit(learner, contestId, automatic)).rejects.toThrow(
        'You have reached the submission limit for this exercise',
      );
    });
  });

  describe('learner view', () => {
    it('lists the learner’s contest submissions with their exercise and outcome', async () => {
      const { contestId, automatic, reviewed } = await contest();
      const learner = await competitor(contestId);
      const first = await submit(learner, contestId, automatic);
      await complete(first.submissionId, halfRight);
      await submit(learner, contestId, reviewed);
      const rival = await competitor(contestId);
      await submit(rival, contestId, automatic);

      const all = await participation.findSubmissions(learner, contestId, {
        page: 1,
        limit: 20,
      });
      const filtered = await participation.findSubmissions(learner, contestId, {
        page: 1,
        limit: 20,
        contestExerciseId: automatic,
      });

      expect(all.meta.total).toBe(2);
      expect(filtered.items).toHaveLength(1);
      expect(filtered.items[0]).toMatchObject({
        id: first.id,
        attemptNumber: 1,
        status: ContestSubmissionStatus.SCORED,
        score: 50,
        contestExercise: {
          id: automatic,
          maximumScore: 100,
          exercise: { title: 'Reverse' },
        },
        submission: {
          status: SubmissionStatus.ACCEPTED,
          score: 5,
          maxScore: 10,
        },
      });
    });

    it('shows one contest submission with its source and feedback', async () => {
      const { contestId, automatic } = await contest();
      const learner = await competitor(contestId);
      const created = await submit(learner, contestId, automatic);
      await complete(created.submissionId, halfRight);

      const detail = await participation.findSubmission(
        learner,
        contestId,
        created.id,
      );

      expect(detail).toMatchObject({
        id: created.id,
        score: 50,
        submission: {
          id: created.submissionId,
          sourceSnapshot: [{ path: 'main.py' }],
          contest: { contestId, contestExerciseId: automatic },
          assessment: { score: 5, tests: { total: 2, passed: 1 } },
        },
      });
      const serialised = JSON.stringify(detail.submission.assessment);
      expect(serialised).not.toContain('hello');
      expect(serialised).not.toContain('olleh');
    });

    it('hides other learners’ contest submissions', async () => {
      const { contestId, automatic } = await contest();
      const learner = await competitor(contestId);
      const created = await submit(learner, contestId, automatic);
      const other = await contest();

      await expect(
        participation.findSubmission('someone-else', contestId, created.id),
      ).rejects.toThrow(new NotFoundException('Contest submission not found'));
      await expect(
        participation.findSubmission(learner, other.contestId, created.id),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('exercise view', () => {
    it('opens a contest-only exercise with its starter files and languages', async () => {
      const { contestId, automatic } = await contest();
      const learner = await competitor(contestId);

      await expect(
        participation.findExercise(learner, contestId, automatic),
      ).resolves.toMatchObject({
        id: automatic,
        maximumScore: 100,
        exercise: {
          id: ids.automatic,
          visibility: 'contest_only',
          languages: [
            { isDefault: true, executionProfile: { language: 'python' } },
          ],
          files: [{ filePath: 'main.py', content: '# reverse the input' }],
        },
      });
    });

    it('opens exercises only for registered learners once the contest starts', async () => {
      const upcoming = await contest({
        start_at: minutes(30),
        status: 'published',
      });
      const learner = await competitor(upcoming.contestId);
      const { contestId, automatic } = await contest();

      await expect(
        participation.findExercise(
          learner,
          upcoming.contestId,
          upcoming.automatic,
        ),
      ).rejects.toThrow(
        new ForbiddenException('This contest has not started yet'),
      );
      await expect(
        participation.findExercise('outsider', contestId, automatic),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects an exercise from another contest', async () => {
      const { contestId } = await contest();
      const other = await contest();
      const learner = await competitor(contestId);

      await expect(
        participation.findExercise(learner, contestId, other.automatic),
      ).rejects.toThrow(new NotFoundException('Contest exercise not found'));
    });
  });
});
