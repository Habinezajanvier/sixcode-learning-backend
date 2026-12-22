import { DataSource } from 'typeorm';

import {
  expectViolation,
  insert as insertRow,
  latestDataSource,
} from './support/database';
import { seedModule } from './support/seed';

interface ReviewFields {
  status: string;
  awardedScore?: number;
  reviewerReference?: string;
  reviewedAt?: Date;
}

describe('grading records', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const review = (fields: ReviewFields) =>
    insert(
      `INSERT INTO manual_reviews (submission_id, assessment_result_id, max_score, status, awarded_score, reviewer_reference, reviewed_at)
       VALUES ($1, $2, 10, $3, $4, $5, $6)`,
      [
        ids.submission,
        ids.result,
        fields.status,
        fields.awardedScore ?? null,
        fields.reviewerReference ?? null,
        fields.reviewedAt ?? null,
      ],
    );

  const adjustment = (newScore: number, reason = 'Late penalty removed') =>
    insert(
      `INSERT INTO score_adjustments (submission_id, assessment_result_id, previous_score, new_score, max_score, reason, adjusted_by)
       VALUES ($1, $2, 4, $3, 10, $4, 'reviewer')`,
      [ids.submission, ids.result, newScore, reason],
    );

  beforeAll(async () => {
    db = await latestDataSource();

    const profileId = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, grading_strategy, requires_manual_review, comparison)
       VALUES ('Reviewed', 'custom', 'manual', true, '{"mode": "exact", "caseSensitive": true}')`,
    );
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
      [await seedModule(db)],
    );
    ids.submission = await insert(
      `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number, max_score)
       VALUES ($1, 'learner', '[]', 1, 10)`,
      [exerciseId],
    );
    const versionId = await insert(
      `INSERT INTO assessment_profile_versions (assessment_profile_id, version, checksum, snapshot)
       VALUES ($1, 1, 'checksum', '{}')`,
      [profileId],
    );
    ids.result = await insert(
      `INSERT INTO assessment_results (submission_id, assessment_profile_version_id, status, grading_strategy, max_score)
       VALUES ($1, $2, 'awaiting_review', 'manual', 10)`,
      [ids.submission, versionId],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('manual reviews', () => {
    afterEach(async () => {
      await db.query(`DELETE FROM manual_reviews`);
    });

    it('requires a reviewer, score and time to complete a review', async () => {
      await expectViolation(review({ status: 'completed' }), '23514');
      await expectViolation(
        review({
          status: 'completed',
          awardedScore: 7,
          reviewerReference: 'reviewer',
        }),
        '23514',
      );

      await review({
        status: 'completed',
        awardedScore: 7,
        reviewerReference: 'reviewer',
        reviewedAt: new Date(),
      });
    });

    it('keeps the awarded score within the maximum', async () => {
      await expectViolation(
        review({ status: 'pending', awardedScore: 10.01 }),
        '23514',
      );
      await expectViolation(
        review({ status: 'pending', awardedScore: -1 }),
        '23514',
      );
    });

    it('allows one open review per assessment result', async () => {
      const first = await review({ status: 'pending' });

      await expectViolation(review({ status: 'pending' }), '23505');

      await db.query(
        `UPDATE manual_reviews SET status = 'cancelled' WHERE id = $1`,
        [first],
      );
      await review({ status: 'pending' });
    });

    it('rejects an unknown review status', async () => {
      await expectViolation(review({ status: 'approved' }), '23514');
    });
  });

  describe('score adjustments', () => {
    it('keeps adjusted scores within the maximum', async () => {
      await adjustment(10);

      await expectViolation(adjustment(10.5), '23514');
      await expectViolation(adjustment(-0.5), '23514');
    });

    it('requires a reason', async () => {
      await expectViolation(adjustment(5, '   '), '23514');
    });

    it('keeps adjustments when the assessment result is removed', async () => {
      await db.query(`DELETE FROM manual_reviews`);
      await db.query(`DELETE FROM assessment_results WHERE id = $1`, [
        ids.result,
      ]);

      const rows = await db.query<{ assessment_result_id: string | null }[]>(
        `SELECT assessment_result_id FROM score_adjustments`,
      );

      expect(rows).toEqual([{ assessment_result_id: null }]);
    });

    it('removes reviews and adjustments with their submission', async () => {
      await db.query(`DELETE FROM submissions WHERE id = $1`, [ids.submission]);

      const [{ count }] = await db.query<{ count: number }[]>(
        `SELECT (SELECT count(*) FROM manual_reviews) + (SELECT count(*) FROM score_adjustments) AS count`,
      );
      expect(Number(count)).toBe(0);
    });
  });
});
