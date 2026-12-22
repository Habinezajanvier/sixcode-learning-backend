import { DataSource } from 'typeorm';

import { SubmissionStatus } from '@/common/constants.common';
import { Migration1797938328914 } from '@/database/migrations/1797938328914-migration';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import {
  expectViolation,
  insert as insertRow,
  migratedDataSource,
} from './support/database';
import { migrationsBefore, migrationsThrough } from './support/migrations';
import { seedModule } from './support/seed';
import { submissionsService } from './support/services';

const source = [{ path: 'main.py', content: 'print(input())' }];

describe('submission migration and lifecycle', () => {
  let db: DataSource;
  let service: SubmissionsService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const legacySubmission = (
    learner: string,
    status: string,
    submittedAt: string,
  ) =>
    insert(
      `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, status, submitted_at)
       VALUES ($1, $2, '[]', $3, $4)`,
      [ids.exercise, learner, status, submittedAt],
    );

  const submission = (id: string) =>
    db.getRepository(SubmissionEntity).findOneByOrFail({ id });

  const transition = (id: string, status: SubmissionStatus, outcome = {}) =>
    db.transaction((manager) =>
      service.transition(manager, id, status, outcome),
    );

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1797938328914),
      async (legacy) => {
        db = legacy;
        ids.module = await seedModule(legacy);
        ids.python = await insert(
          `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
           VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
        );
        ids.exercise = await insert(
          `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'Echo', 'beginner', 'published')`,
          [ids.module],
        );
        ids.language = await insert(
          `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
          [ids.exercise, ids.python],
        );
        ids.noLanguage = await insert(
          `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'No language', 'beginner', 'published')`,
          [ids.module],
        );

        ids.third = await legacySubmission(
          'a',
          'pending',
          '2026-03-03T00:00:00Z',
        );
        ids.first = await legacySubmission(
          'a',
          'completed',
          '2026-03-01T00:00:00Z',
        );
        ids.second = await legacySubmission(
          'a',
          'processing',
          '2026-03-02T00:00:00Z',
        );
        ids.other = await legacySubmission(
          'b',
          'failed',
          '2026-03-01T00:00:00Z',
        );
        ids.contestEntry = await legacySubmission(
          'c',
          'pending',
          '2026-03-01T00:00:00Z',
        );
        await insert(
          `INSERT INTO exercise_progress (learner_reference, exercise_id, attempts) VALUES ('a', $1, 3), ('c', $1, 1)`,
          [ids.exercise],
        );

        const contestId = await insert(
          `INSERT INTO contests (title, start_at, end_at) VALUES ('Contest', '2026-03-01', '2026-03-02')`,
        );
        const contestExerciseId = await insert(
          `INSERT INTO contest_exercises (contest_id, exercise_id) VALUES ($1, $2)`,
          [contestId, ids.exercise],
        );
        const participantId = await insert(
          `INSERT INTO contest_participants (contest_id, learner_reference) VALUES ($1, 'c')`,
          [contestId],
        );
        await insert(
          `INSERT INTO contest_submissions (contest_id, contest_exercise_id, contest_participant_id, submission_id)
           VALUES ($1, $2, $3, $4)`,
          [contestId, contestExerciseId, participantId, ids.contestEntry],
        );
      },
      migrationsBefore(Migration1797938328914),
    );

    service = submissionsService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('migrating existing submissions', () => {
    it('numbers attempts per learner and exercise in submission order', async () => {
      const rows = await db.query<{ id: string; attempt_number: number }[]>(
        `SELECT id, attempt_number FROM submissions`,
      );
      const attempts = Object.fromEntries(
        rows.map((row) => [row.id, row.attempt_number]),
      );

      expect(attempts).toEqual({
        [ids.first]: 1,
        [ids.second]: 2,
        [ids.third]: 3,
        [ids.other]: 1,
        [ids.contestEntry]: 1,
      });
    });

    it('maps the old statuses onto the new lifecycle', async () => {
      expect((await submission(ids.first)).status).toBe('executed');
      expect((await submission(ids.second)).status).toBe('running');
      expect((await submission(ids.third)).status).toBe('pending');
      expect((await submission(ids.other)).status).toBe('failed');
    });

    it('marks contest submissions and records the language used', async () => {
      const contest = await submission(ids.contestEntry);
      const practice = await submission(ids.first);

      expect(contest.context).toBe('contest');
      expect(practice.context).toBe('practice');
      expect(practice.executionProfileId).toBe(ids.python);
    });

    it('brings attempt counters in line with existing submissions', async () => {
      const rows = await db.query<
        { learner_reference: string; attempts: number }[]
      >(
        `SELECT learner_reference, attempts FROM exercise_progress ORDER BY learner_reference`,
      );

      expect(rows).toEqual([
        { learner_reference: 'a', attempts: 3 },
        { learner_reference: 'b', attempts: 1 },
        { learner_reference: 'c', attempts: 1 },
      ]);
    });
  });

  describe('submitting', () => {
    beforeAll(async () => {
      const profileId = await insert(
        `INSERT INTO assessment_profiles (name, assessment_type, comparison)
         VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
      );
      await insert(
        `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, is_hidden)
         VALUES ($1, 'Hidden echo', 'output', 'hi', 'hi', true)`,
        [profileId],
      );
      await db.query(
        `UPDATE exercises SET assessment_profile_id = $1, max_score = 20, time_limit = 500,
           assessment_overrides = '{"gradingStrategy": "binary"}'
         WHERE id = $2`,
        [profileId, ids.exercise],
      );
    });

    it('continues the attempt numbering and freezes the context', async () => {
      const created = await service.create('a', {
        exerciseId: ids.exercise,
        sourceSnapshot: source,
      });
      const stored = await submission(created.id);

      expect(stored).toMatchObject({
        attemptNumber: 4,
        context: 'practice',
        status: 'pending',
        maxScore: 20,
        executionProfileId: ids.python,
        executionSettings: {
          providerLanguageKey: '71',
          timeLimit: 500,
          timeout: 10000,
        },
        assessmentSettings: {
          gradingStrategy: 'binary',
          comparison: { mode: 'trimmed', caseSensitive: true },
          maxScore: 20,
        },
      });
      expect(stored.assessmentProfileVersionId).not.toBeNull();
    });

    it('does not return the frozen settings to the learner', async () => {
      const created = await service.create('a', {
        exerciseId: ids.exercise,
        sourceSnapshot: source,
      });

      const response = JSON.parse(JSON.stringify(created)) as object;

      expect(response).not.toHaveProperty('executionSettings');
      expect(response).not.toHaveProperty('assessmentSettings');
      expect(response).not.toHaveProperty('learnerReference');
      expect(created.executionProfile).toEqual({
        id: ids.python,
        language: 'python',
        languageVersion: null,
      });
    });

    it('keeps earlier submissions unchanged when the exercise changes', async () => {
      const before = await service.create('e', {
        exerciseId: ids.exercise,
        sourceSnapshot: source,
      });
      await db.query(`UPDATE exercises SET time_limit = 900 WHERE id = $1`, [
        ids.exercise,
      ]);
      await db.query(`UPDATE test_cases SET expected_output = 'changed'`);
      const after = await service.create('e', {
        exerciseId: ids.exercise,
        sourceSnapshot: source,
      });

      const [first, second] = await Promise.all([
        submission(before.id),
        submission(after.id),
      ]);

      expect(first.executionSettings?.timeLimit).toBe(500);
      expect(second.executionSettings?.timeLimit).toBe(900);
      expect(second.assessmentProfileVersionId).not.toBe(
        first.assessmentProfileVersionId,
      );
    });

    it('gives concurrent submissions distinct attempt numbers', async () => {
      const created = await Promise.all(
        Array.from({ length: 6 }, () =>
          service.create('d', {
            exerciseId: ids.exercise,
            sourceSnapshot: source,
          }),
        ),
      );

      expect(
        created.map((entry) => entry.attemptNumber).sort((a, b) => a - b),
      ).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it('rejects an exercise without a language to run in', async () => {
      await expect(
        service.create('a', {
          exerciseId: ids.noLanguage,
          sourceSnapshot: source,
        }),
      ).rejects.toThrow('This exercise has no language to run submissions in');
    });

    it('rejects a language from another exercise', async () => {
      const otherLanguage = await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
        [ids.noLanguage, ids.python],
      );

      await expect(
        service.create('a', {
          exerciseId: ids.exercise,
          exerciseLanguageId: otherLanguage,
          sourceSnapshot: source,
        }),
      ).rejects.toThrow('This language is not available for the exercise');
    });
  });

  describe('lifecycle', () => {
    let id: string;

    beforeEach(async () => {
      id = (
        await service.create('lifecycle', {
          exerciseId: ids.exercise,
          sourceSnapshot: source,
        })
      ).id;
    });

    it('moves through the lifecycle and records completion', async () => {
      for (const status of [
        SubmissionStatus.QUEUED,
        SubmissionStatus.RUNNING,
        SubmissionStatus.EXECUTED,
        SubmissionStatus.ASSESSING,
      ]) {
        expect(await transition(id, status)).toBe(true);
      }
      expect((await submission(id)).completedAt).toBeNull();

      expect(
        await transition(id, SubmissionStatus.ACCEPTED, {
          score: 20,
          passed: true,
        }),
      ).toBe(true);

      const accepted = await submission(id);
      expect(accepted).toMatchObject({
        status: 'accepted',
        score: 20,
        passed: true,
      });
      expect(accepted.completedAt).toBeInstanceOf(Date);

      await transition(id, SubmissionStatus.ASSESSING);
      expect((await submission(id)).completedAt).toBeNull();
    });

    it('refuses transitions the lifecycle does not allow', async () => {
      expect(await transition(id, SubmissionStatus.ACCEPTED)).toBe(false);
      expect(await transition(id, SubmissionStatus.EXECUTED)).toBe(false);
      expect((await submission(id)).status).toBe('pending');
    });

    it('applies a duplicated transition once', async () => {
      await transition(id, SubmissionStatus.QUEUED);

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          transition(id, SubmissionStatus.RUNNING),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it('never leaves a cancelled submission', async () => {
      await transition(id, SubmissionStatus.CANCELLED);

      expect(await transition(id, SubmissionStatus.QUEUED)).toBe(false);
      expect((await submission(id)).completedAt).toBeInstanceOf(Date);
    });
  });

  describe('constraints', () => {
    const job = (submissionId: string, status: string, key: string) =>
      insert(
        `INSERT INTO execution_jobs (submission_id, execution_profile_id, status, idempotency_key)
         VALUES ($1, $2, $3, $4)`,
        [submissionId, ids.python, status, key],
      );

    it('rejects a score above the maximum', async () => {
      await expectViolation(
        db.query(
          `UPDATE submissions SET max_score = 10, score = 11 WHERE id = $1`,
          [ids.first],
        ),
        '23514',
      );
    });

    it('rejects an unknown context, status or failure reason', async () => {
      for (const assignment of [
        `context = 'exam'`,
        `status = 'completed'`,
        `failure_reason = 'wrong_answer'`,
      ]) {
        await expectViolation(
          db.query(`UPDATE submissions SET ${assignment} WHERE id = $1`, [
            ids.first,
          ]),
          '23514',
        );
      }
    });

    it('rejects a repeated attempt number', async () => {
      await expectViolation(
        db.query(`UPDATE submissions SET attempt_number = 1 WHERE id = $1`, [
          ids.second,
        ]),
        '23505',
      );
    });

    it('accepts an idempotency key once per learner', async () => {
      await db.query(
        `UPDATE submissions SET idempotency_key = 'k1' WHERE id IN ($1, $2)`,
        [ids.first, ids.other],
      );

      await expectViolation(
        db.query(
          `UPDATE submissions SET idempotency_key = 'k1' WHERE id = $1`,
          [ids.second],
        ),
        '23505',
      );
    });

    it('allows one active execution job per submission', async () => {
      await job(ids.first, 'queued', 'first-1');

      await expectViolation(job(ids.first, 'running', 'first-2'), '23505');

      await db.query(
        `UPDATE execution_jobs SET status = 'failed' WHERE idempotency_key = 'first-1'`,
      );
      await job(ids.first, 'queued', 'first-2');
    });

    it('stores each run position once per job', async () => {
      const jobId = await job(ids.second, 'running', 'second-1');
      const run = `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 0, 'completed')`;

      await db.query(run, [jobId]);
      await expectViolation(db.query(run, [jobId]), '23505');
      await expectViolation(
        db.query(
          `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 1, 'accepted')`,
          [jobId],
        ),
        '23514',
      );
    });
  });

  describe('reverting', () => {
    it('refuses to revert while execution jobs exist', async () => {
      await expect(db.undoLastMigration()).rejects.toThrow(
        'This migration reshapes "execution_runs" and needs it to be empty',
      );
    });

    it('maps the statuses back once the jobs are gone', async () => {
      await db.query(`DELETE FROM execution_jobs`);
      await db.undoLastMigration();

      const rows = await db.query<{ status: string }[]>(
        `SELECT DISTINCT status FROM submissions ORDER BY status`,
      );

      expect(rows.map((row) => row.status)).toEqual([
        'completed',
        'failed',
        'pending',
        'processing',
      ]);
    });
  });
});
