import { DataSource } from 'typeorm';

import { Migration1797938328914 } from '@/database/migrations/1797938328914-migration';
import { insert as insertRow, migratedDataSource } from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('submission lifecycle migration', () => {
  let db: DataSource;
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

  const submission = async (id: string) => {
    const [row] = await db.query<Record<string, unknown>[]>(
      `SELECT status, context, attempt_number, execution_profile_id FROM submissions WHERE id = $1`,
      [id],
    );
    return row;
  };

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1797938328914),
      async (legacy) => {
        db = legacy;
        ids.python = await insert(
          `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
           VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
        );
        ids.exercise = await insert(
          `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'Echo', 'beginner', 'published')`,
          [await seedModule(legacy)],
        );
        await insert(
          `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
          [ids.exercise, ids.python],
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
  });

  afterAll(async () => {
    await db?.destroy();
  });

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
    expect(await submission(ids.contestEntry)).toMatchObject({
      context: 'contest',
    });
    expect(await submission(ids.first)).toMatchObject({
      context: 'practice',
      execution_profile_id: ids.python,
    });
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

  it('refuses to revert while execution jobs exist', async () => {
    await insert(
      `INSERT INTO execution_jobs (submission_id, execution_profile_id, idempotency_key) VALUES ($1, $2, 'job')`,
      [ids.first, ids.python],
    );

    await expect(db.undoLastMigration()).rejects.toThrow(
      'This migration reshapes "execution_jobs" and needs it to be empty',
    );
  });

  it('maps the statuses back once the jobs are gone', async () => {
    await db.query(`DELETE FROM execution_jobs`);
    await db.query(`UPDATE submissions SET status = 'accepted' WHERE id = $1`, [
      ids.third,
    ]);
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
