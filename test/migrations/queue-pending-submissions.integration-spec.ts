import { DataSource } from 'typeorm';

import { Migration1798007855889 } from '@/database/migrations/1798007855889-migration';
import { insert as insertRow, migratedDataSource } from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('queue pending submissions migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1798007855889),
      async (legacy) => {
        const insert = (sql: string, params: unknown[] = []) =>
          insertRow(legacy, sql, params);
        const profileId = await insert(
          `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
           VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 1000, 5000, 128, 1000)`,
        );
        const exerciseId = await insert(
          `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
          [await seedModule(legacy)],
        );
        const submission = (
          attempt: number,
          status: string,
          profile: string | null = profileId,
        ) =>
          insert(
            `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number, status, execution_profile_id, execution_settings)
             VALUES ($1, 'learner', '[]', $2, $3, $4, $5)`,
            [
              exerciseId,
              attempt,
              status,
              profile,
              profile ? { timeout: 5000 } : null,
            ],
          );

        ids.pending = await submission(1, 'pending');
        ids.unconfigured = await submission(2, 'pending', null);
        ids.executed = await submission(3, 'executed');
      },
      migrationsBefore(Migration1798007855889),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  const statusOf = async (id: string) =>
    (
      await db.query<{ status: string }[]>(
        `SELECT status FROM submissions WHERE id = $1`,
        [id],
      )
    )[0].status;

  it('queues a first job for each pending submission', async () => {
    const jobs = await db.query<
      {
        submission_id: string;
        status: string;
        attempt: number;
        idempotency_key: string;
        dispatched_at: Date | null;
      }[]
    >(
      `SELECT submission_id, status, attempt, idempotency_key, dispatched_at FROM execution_jobs`,
    );

    expect(jobs).toEqual([
      {
        submission_id: ids.pending,
        status: 'queued',
        attempt: 1,
        idempotency_key: `${ids.pending}:1`,
        dispatched_at: null,
      },
    ]);
    await expect(statusOf(ids.pending)).resolves.toBe('queued');
  });

  it('leaves submissions that cannot run, or already ran, alone', async () => {
    await expect(statusOf(ids.unconfigured)).resolves.toBe('pending');
    await expect(statusOf(ids.executed)).resolves.toBe('executed');
  });
});
