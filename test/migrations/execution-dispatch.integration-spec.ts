import { DataSource } from 'typeorm';

import { Migration1798005625661 } from '@/database/migrations/1798005625661-migration';
import { insert as insertRow, migratedDataSource } from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('execution dispatch migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1798005625661),
      async (legacy) => {
        const insert = (sql: string, params: unknown[] = []) =>
          insertRow(legacy, sql, params);
        const profileId = await insert(
          `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
           VALUES ('C', 'container', 'judge0', 'c', '50', 'batch', 1000, 5000, 128, 1000)`,
        );
        const exerciseId = await insert(
          `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
          [await seedModule(legacy)],
        );
        const submissionId = await insert(
          `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number)
           VALUES ($1, 'learner', '[]', 1)`,
          [exerciseId],
        );
        ids.job = await insert(
          `INSERT INTO execution_jobs (submission_id, execution_profile_id, status, attempt, idempotency_key)
           VALUES ($1, $2, 'succeeded', 1, 'legacy:1')`,
          [submissionId, profileId],
        );
        ids.compileError = await insert(
          `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 0, 'compilation_error')`,
          [ids.job],
        );
        ids.completed = await insert(
          `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 1, 'completed')`,
          [ids.job],
        );
      },
      migrationsBefore(Migration1798005625661),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('marks existing compilation errors as failed compilations', async () => {
    const rows = await db.query<
      { id: string; compilation_status: string; output_truncated: boolean }[]
    >(`SELECT id, compilation_status, output_truncated FROM execution_runs`);
    const runs = Object.fromEntries(rows.map(({ id, ...run }) => [id, run]));

    expect(runs).toEqual({
      [ids.compileError]: {
        compilation_status: 'failed',
        output_truncated: false,
      },
      [ids.completed]: {
        compilation_status: 'not_required',
        output_truncated: false,
      },
    });
  });

  it('treats existing jobs as available and not yet dispatched', async () => {
    const [job] = await db.query<
      { available_at: Date; dispatched_at: Date | null }[]
    >(`SELECT available_at, dispatched_at FROM execution_jobs WHERE id = $1`, [
      ids.job,
    ]);

    expect(job.available_at).toBeInstanceOf(Date);
    expect(job.dispatched_at).toBeNull();
  });

  it('reverts', async () => {
    await db.undoLastMigration();

    const columns = await db.query<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name IN ('execution_jobs', 'execution_runs')
         AND column_name IN ('available_at', 'dispatched_at', 'compilation_status', 'output_truncated')`,
    );
    expect(columns).toEqual([]);
  });
});
