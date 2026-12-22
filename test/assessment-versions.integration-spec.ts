import { DataSource } from 'typeorm';

import { AssessmentProfilesService } from '@/modules/assessment-profiles/assessment-profiles.service';
import {
  expectViolation,
  insert as insertRow,
  latestDataSource,
} from './support/database';
import { seedModule } from './support/seed';
import { assessmentProfilesService } from './support/services';

describe('assessment versions and results', () => {
  let db: DataSource;
  let service: AssessmentProfilesService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const currentVersion = () =>
    db.transaction((manager) => service.currentVersion(manager, ids.profile));

  beforeAll(async () => {
    db = await latestDataSource();
    service = assessmentProfilesService(db);

    ids.profile = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "exact", "caseSensitive": true}')`,
    );
    ids.testCase = await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, weight)
       VALUES ($1, 'Echo', 'output', 'hi', 'hi', 2)`,
      [ids.profile],
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, expected_output, is_enabled)
       VALUES ($1, 'Disabled', 'output', 'x', false)`,
      [ids.profile],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('versions', () => {
    it('creates the first version from the enabled test cases', async () => {
      const version = await currentVersion();

      expect(version.version).toBe(1);
      expect(version.snapshot.testCases.map((test) => test.id)).toEqual([
        ids.testCase,
      ]);
      expect(version.snapshot.rules).toMatchObject({
        scorePrecision: 2,
        roundingMode: 'half_up',
      });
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

    it('creates a new version when the rounding rule changes', async () => {
      await db.query(
        `UPDATE assessment_profiles SET rounding_mode = 'down' WHERE id = $1`,
        [ids.profile],
      );

      const version = await currentVersion();

      expect(version.version).toBe(3);
      expect(version.snapshot.rules.roundingMode).toBe('down');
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
      const exerciseId = await insert(
        `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
        [await seedModule(db)],
      );
      const submissionId = await insert(
        `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number)
         VALUES ($1, 'learner', '[]', 1)`,
        [exerciseId],
      );
      ids.version = (await currentVersion()).id;
      ids.result = await insert(
        `INSERT INTO assessment_results (submission_id, assessment_profile_version_id, grading_strategy, max_score)
         VALUES ($1, $2, 'partial', 10)`,
        [submissionId, ids.version],
      );
    });

    it.each([
      ['manual grading without review', `grading_strategy = 'manual'`],
      ['a passing percentage above 100', `passing_percentage = 101`],
      ['an unknown grading strategy', `grading_strategy = 'curve'`],
      ['an unknown feedback visibility', `feedback_visibility = 'all'`],
      ['a zero timeout', `timeout = 0`],
      ['more than two decimals', `score_precision = 3`],
      ['an unknown rounding mode', `rounding_mode = 'banker'`],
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
});
