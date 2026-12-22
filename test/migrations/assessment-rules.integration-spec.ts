import { DataSource } from 'typeorm';

import { Migration1797938044123 } from '@/database/migrations/1797938044123-migration';
import {
  expectViolation,
  insert as insertRow,
  migratedDataSource,
} from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

describe('assessment rules migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  beforeAll(async () => {
    db = await migratedDataSource(
      migrationsThrough(Migration1797938044123),
      async (legacy) => {
        db = legacy;
        ids.profile = await insert(
          `INSERT INTO assessment_profiles (name, assessment_type, configuration)
           VALUES ('Legacy', 'output_match', '{"note": "kept"}')`,
        );
        ids.testCase = await insert(
          `INSERT INTO test_cases (assessment_profile_id, title, test_type, weight)
           VALUES ($1, 'Legacy test', 'output', 2)`,
          [ids.profile],
        );
        const exerciseId = await insert(
          `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
          [await seedModule(legacy)],
        );
        ids.submission = await insert(
          `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot) VALUES ($1, 'learner', '[]')`,
          [exerciseId],
        );
      },
      migrationsBefore(Migration1797938044123),
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('gives existing profiles explicit, non-normalising rules', async () => {
    const [profile] = await db.query<Record<string, unknown>[]>(
      `SELECT grading_strategy, passing_percentage, comparison, configuration, feedback_visibility
       FROM assessment_profiles WHERE id = $1`,
      [ids.profile],
    );

    expect(profile).toEqual({
      grading_strategy: 'partial',
      passing_percentage: '100.00',
      comparison: { mode: 'exact', caseSensitive: true },
      configuration: { note: 'kept' },
      feedback_visibility: 'summary',
    });
  });

  it('keeps existing test cases enabled', async () => {
    const [testCase] = await db.query<Record<string, unknown>[]>(
      `SELECT is_enabled, weight FROM test_cases WHERE id = $1`,
      [ids.testCase],
    );

    expect(testCase).toEqual({ is_enabled: true, weight: '2.00' });
  });

  it('requires new profiles to choose a comparison', async () => {
    await expectViolation(
      db.query(
        `INSERT INTO assessment_profiles (name, assessment_type) VALUES ('No comparison', 'output_match')`,
      ),
      '23502',
    );
  });

  it('refuses to revert while assessment results exist', async () => {
    const versionId = await insert(
      `INSERT INTO assessment_profile_versions (assessment_profile_id, version, checksum, snapshot)
       VALUES ($1, 1, 'checksum', '{}')`,
      [ids.profile],
    );
    await insert(
      `INSERT INTO assessment_results (submission_id, assessment_profile_version_id, grading_strategy, max_score)
       VALUES ($1, $2, 'partial', 10)`,
      [ids.submission, versionId],
    );

    await expect(db.undoLastMigration()).rejects.toThrow(
      'This migration reshapes "assessment_results" and needs it to be empty',
    );
  });

  it('reverts once the results are gone', async () => {
    await db.query(`DELETE FROM assessment_results`);
    await db.query(`DELETE FROM assessment_profile_versions`);

    await db.undoLastMigration();

    const columns = await db.query<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'assessment_profiles' AND column_name = 'comparison'`,
    );
    expect(columns).toEqual([]);
  });

  it('refuses to migrate while results of the old shape exist', async () => {
    await insert(
      `INSERT INTO assessment_results (submission_id, assessment_profile_id, status) VALUES ($1, $2, 'passed')`,
      [ids.submission, ids.profile],
    );

    await expect(db.runMigrations()).rejects.toThrow(
      'This migration reshapes "assessment_results" and needs it to be empty',
    );

    await db.query(`DELETE FROM assessment_results`);
    await db.runMigrations();
  });
});
