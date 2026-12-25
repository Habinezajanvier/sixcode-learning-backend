import { DataSource } from 'typeorm';

import { Migration1798168869523 } from '@/database/migrations/1798168869523-migration';
import { insert as insertRow, migratedDataSource } from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('assessment result execution job migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const job = (
    submissionId: string,
    attempt: number,
    status: string,
    completedAt: string,
  ) =>
    insert(
      `INSERT INTO execution_jobs (submission_id, execution_profile_id, status, attempt, idempotency_key, completed_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        submissionId,
        ids.python,
        status,
        attempt,
        `${submissionId}:${attempt}`,
        completedAt,
      ],
    );

  const result = (submissionId: string, status: string, createdAt: string) =>
    insert(
      `INSERT INTO assessment_results (submission_id, assessment_profile_version_id, status, grading_strategy, max_score, created_at)
       VALUES ($1, $2, $3, 'partial', 10, $4)`,
      [submissionId, ids.version, status, createdAt],
    );

  const executionJob = async (resultId: string) => {
    const [row] = await db.query<{ execution_job_id: string | null }[]>(
      `SELECT execution_job_id FROM assessment_results WHERE id = $1`,
      [resultId],
    );
    return row.execution_job_id;
  };

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1798168869523),
      async (legacy) => {
        db = legacy;
        ids.python = await insert(
          `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
           VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
        );
        const profileId = await insert(
          `INSERT INTO assessment_profiles (name, assessment_type, comparison)
           VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
        );
        ids.version = await insert(
          `INSERT INTO assessment_profile_versions (assessment_profile_id, version, checksum, snapshot)
           VALUES ($1, 1, 'checksum', '{}')`,
          [profileId],
        );
        const exerciseId = await insert(
          `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Echo', 'beginner')`,
          [await seedModule(legacy)],
        );
        const submission = (learner: string) =>
          insert(
            `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number, max_score)
             VALUES ($1, $2, '[]', 1, 10)`,
            [exerciseId, learner],
          );

        ids.retried = await submission('a');
        ids.firstJob = await job(
          ids.retried,
          1,
          'succeeded',
          '2026-05-01T10:00:00Z',
        );
        ids.secondJob = await job(
          ids.retried,
          2,
          'succeeded',
          '2026-05-01T10:05:00Z',
        );
        ids.errorResult = await result(
          ids.retried,
          'error',
          '2026-05-01T10:00:01Z',
        );
        ids.gradedResult = await result(
          ids.retried,
          'completed',
          '2026-05-01T10:05:01Z',
        );

        ids.unexecuted = await submission('b');
        await job(ids.unexecuted, 1, 'failed', '2026-05-01T10:00:00Z');
        ids.orphanResult = await result(
          ids.unexecuted,
          'completed',
          '2026-05-01T10:00:01Z',
        );
      },
      migrationsBefore(Migration1798168869523),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('links each result to the execution it assessed', async () => {
    await expect(executionJob(ids.errorResult)).resolves.toBe(ids.firstJob);
    await expect(executionJob(ids.gradedResult)).resolves.toBe(ids.secondJob);
  });

  it('leaves a result without a successful execution unlinked', async () => {
    await expect(executionJob(ids.orphanResult)).resolves.toBeNull();
  });
});
