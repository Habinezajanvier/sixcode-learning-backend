import { DataSource } from 'typeorm';

import { Migration1797939186916 } from '@/database/migrations/1797939186916-migration';
import { insert as insertRow, migratedDataSource } from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('grading records migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1797939186916),
      async (legacy) => {
        db = legacy;
        ids.profile = await insert(
          `INSERT INTO assessment_profiles (name, assessment_type, comparison)
           VALUES ('Existing', 'output_match', '{"mode": "exact", "caseSensitive": true}')`,
        );
      },
      migrationsBefore(Migration1797939186916),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('rounds existing profiles half up to two decimals', async () => {
    const [profile] = await db.query<Record<string, unknown>[]>(
      `SELECT score_precision, rounding_mode FROM assessment_profiles WHERE id = $1`,
      [ids.profile],
    );

    expect(profile).toEqual({ score_precision: 2, rounding_mode: 'half_up' });
  });

  it('refuses to revert while score adjustments exist', async () => {
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
      [await seedModule(db)],
    );
    const submissionId = await insert(
      `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number)
       VALUES ($1, 'learner', '[]', 1)`,
      [exerciseId],
    );
    await insert(
      `INSERT INTO score_adjustments (submission_id, new_score, max_score, reason, adjusted_by)
       VALUES ($1, 5, 10, 'Regraded', 'reviewer')`,
      [submissionId],
    );

    await expect(db.undoLastMigration()).rejects.toThrow(
      'This migration reshapes "score_adjustments" and needs it to be empty',
    );
  });

  it('reverts once the grading records are gone', async () => {
    await db.query(`DELETE FROM score_adjustments`);
    await db.undoLastMigration();

    const tables = await db.query<{ table_name: string }[]>(
      `SELECT table_name FROM information_schema.tables WHERE table_name IN ('manual_reviews', 'score_adjustments')`,
    );
    expect(tables).toEqual([]);
  });
});
