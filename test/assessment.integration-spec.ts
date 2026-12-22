import { DataSource } from 'typeorm';

import { Migration1797938044123 } from '@/database/migrations/1797938044123-migration';
import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import {
  expectViolation,
  insert as insertRow,
  migratedDataSource,
} from './support/database';
import { migrationsBefore, migrationsThrough } from './support/migrations';
import { seedModule } from './support/seed';
import { assessmentProfilesService } from './support/services';

describe('assessment migration and versions', () => {
  let db: DataSource;
  let service: AssessmentProfilesService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const currentVersion = () =>
    db.transaction((manager) => service.currentVersion(manager, ids.profile));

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
      },
      migrationsBefore(Migration1797938044123),
    );

    service = assessmentProfilesService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('migrating existing data', () => {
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
  });

  describe('assessment versions', () => {
    it('creates the first version from the enabled test cases', async () => {
      const version = await currentVersion();

      expect(version.version).toBe(1);
      expect(version.snapshot.testCases.map((test) => test.id)).toEqual([
        ids.testCase,
      ]);
    });

    it('reuses the latest version while nothing changes', async () => {
      const first = await currentVersion();
      const again = await currentVersion();

      expect(again.id).toBe(first.id);
    });

    it('creates a new version after a change, once, under concurrency', async () => {
      await db.query(`UPDATE test_cases SET weight = 3 WHERE id = $1`, [
        ids.testCase,
      ]);

      const versions = await Promise.all(
        Array.from({ length: 5 }, () => currentVersion()),
      );

      expect(new Set(versions.map((version) => version.id)).size).toBe(1);
      expect(versions[0].version).toBe(2);
      expect(versions[0].snapshot.testCases[0].weight).toBe(3);
    });

    it('keeps old snapshots when test cases are deleted', async () => {
      await db.query(`DELETE FROM test_cases WHERE id = $1`, [ids.testCase]);

      const [first] = await db.query<{ snapshot: { testCases: unknown[] } }[]>(
        `SELECT snapshot FROM assessment_profile_versions WHERE assessment_profile_id = $1 AND version = 1`,
        [ids.profile],
      );

      expect(first.snapshot.testCases).toHaveLength(1);
      expect((await currentVersion()).snapshot.testCases).toEqual([]);
    });

    it('keeps a profile that has versions', async () => {
      await expectViolation(
        db.query(`DELETE FROM assessment_profiles WHERE id = $1`, [
          ids.profile,
        ]),
        '23503',
      );
    });

    it('numbers each version once per profile', async () => {
      await expectViolation(
        db.query(
          `INSERT INTO assessment_profile_versions (assessment_profile_id, version, checksum, snapshot)
           VALUES ($1, 1, 'x', '{}')`,
          [ids.profile],
        ),
        '23505',
      );
    });
  });

  describe('constraints', () => {
    beforeAll(async () => {
      const moduleId = await seedModule(db);
      const exerciseId = await insert(
        `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
        [moduleId],
      );
      ids.submission = await insert(
        `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot) VALUES ($1, 'learner', '[]')`,
        [exerciseId],
      );
      ids.version = (await currentVersion()).id;
      ids.result = await insert(
        `INSERT INTO assessment_results (submission_id, assessment_profile_version_id, grading_strategy, max_score)
         VALUES ($1, $2, 'partial', 10)`,
        [ids.submission, ids.version],
      );
    });

    it.each([
      ['manual grading without review', `grading_strategy = 'manual'`],
      ['a passing percentage above 100', `passing_percentage = 101`],
      ['an unknown grading strategy', `grading_strategy = 'curve'`],
      ['an unknown feedback visibility', `feedback_visibility = 'all'`],
      ['a zero timeout', `timeout = 0`],
    ])('rejects a profile with %s', async (_, assignment) => {
      await expectViolation(
        db.query(`UPDATE assessment_profiles SET ${assignment} WHERE id = $1`, [
          ids.profile,
        ]),
        '23514',
      );
    });

    it.each([
      ['a score above the maximum', `score = 11`],
      ['a negative score', `score = -1`],
      ['a percentage above 100', `percentage = 100.5`],
      ['an unknown status', `status = 'passed'`],
      ['an unknown failure reason', `failure_reason = 'oops'`],
    ])('rejects an assessment result with %s', async (_, assignment) => {
      await expectViolation(
        db.query(`UPDATE assessment_results SET ${assignment} WHERE id = $1`, [
          ids.result,
        ]),
        '23514',
      );
    });

    it('rejects awarded marks above the test maximum', async () => {
      await expectViolation(
        db.query(
          `INSERT INTO test_case_results (assessment_result_id, test_case_id, position, status, marks_awarded, max_marks, is_hidden)
           VALUES ($1, $2, 0, 'passed', 3, 2, false)`,
          [ids.result, ids.testCase],
        ),
        '23514',
      );
    });

    it('records each test case once per assessment result', async () => {
      const row = `INSERT INTO test_case_results (assessment_result_id, test_case_id, position, status, marks_awarded, max_marks, is_hidden)
                   VALUES ($1, $2, 0, 'passed', 2, 2, true)`;

      await db.query(row, [ids.result, ids.testCase]);
      await expectViolation(db.query(row, [ids.result, ids.testCase]), '23505');
    });

    it('keeps a version that assessment results use', async () => {
      await expectViolation(
        db.query(`DELETE FROM assessment_profile_versions WHERE id = $1`, [
          ids.version,
        ]),
        '23503',
      );
    });
  });

  describe('reverting', () => {
    it('refuses to revert while assessment results exist', async () => {
      await expect(db.undoLastMigration()).rejects.toThrow(
        'This migration reshapes "test_case_results" and needs it to be empty',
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
  });
});
