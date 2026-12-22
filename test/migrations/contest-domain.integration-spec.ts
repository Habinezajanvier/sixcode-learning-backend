import { DataSource } from 'typeorm';

import { Migration1797939842113 } from '@/database/migrations/1797939842113-migration';
import {
  insert as insertRow,
  migratedDataSource,
  resetSchema,
  testDataSource,
} from '../support/database';
import { migrationsBefore, migrationsThrough } from '../support/migrations';
import { seedModule } from '../support/seed';

const previous = migrationsBefore(Migration1797939842113);
const through = migrationsThrough(Migration1797939842113);

async function seedContest(db: DataSource) {
  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);
  const exerciseId = await insert(
    `INSERT INTO exercises (module_id, title, difficulty) VALUES ($1, 'Exercise', 'beginner')`,
    [await seedModule(db)],
  );
  const contestId = await insert(
    `INSERT INTO contests (title, start_at, end_at, status)
     VALUES ('Contest', '2026-01-01T09:00:00Z', '2026-01-01T12:00:00Z', 'ended')`,
  );
  const contestExerciseId = await insert(
    `INSERT INTO contest_exercises (contest_id, exercise_id) VALUES ($1, $2)`,
    [contestId, exerciseId],
  );
  const participantId = await insert(
    `INSERT INTO contest_participants (contest_id, learner_reference, status, registered_at, joined_at)
     VALUES ($1, 'learner', 'active', '2026-01-01T08:00:00Z', '2026-01-01T09:10:00Z')`,
    [contestId],
  );
  const lateParticipantId = await insert(
    `INSERT INTO contest_participants (contest_id, learner_reference, registered_at)
     VALUES ($1, 'latecomer', '2026-01-01T10:30:00Z')`,
    [contestId],
  );
  const privateContestId = await insert(
    `INSERT INTO contests (title, start_at, end_at, status, visibility)
     VALUES ('Private', '2026-01-01T09:00:00Z', '2026-01-01T12:00:00Z', 'ended', 'private')`,
  );

  return {
    exerciseId,
    contestId,
    contestExerciseId,
    participantId,
    lateParticipantId,
    privateContestId,
  };
}

describe('contest domain migration', () => {
  let db: DataSource;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    db = await migratedDataSource(
      through,
      async (legacy) => {
        Object.assign(ids, await seedContest(legacy));

        const submitted = [
          '2026-01-01T09:40:00Z',
          '2026-01-01T09:10:00Z',
          '2026-01-01T09:20:00Z',
        ];
        for (const [index, submittedAt] of submitted.entries()) {
          const submissionId = await insertRow(
            legacy,
            `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number, submitted_at)
             VALUES ($1, 'learner', '[]', $2, $3)`,
            [ids.exerciseId, index + 1, submittedAt],
          );
          ids[submittedAt] = await insertRow(
            legacy,
            `INSERT INTO contest_submissions (contest_id, contest_exercise_id, contest_participant_id, submission_id, submitted_at)
             VALUES ($1, $2, $3, $4, $5)`,
            [
              ids.contestId,
              ids.contestExerciseId,
              ids.participantId,
              submissionId,
              submittedAt,
            ],
          );
          if (index === 2) ids.bestSubmission = submissionId;
        }

        await insertRow(
          legacy,
          `INSERT INTO contest_exercise_scores (contest_participant_id, contest_exercise_id, best_submission_id, score)
           VALUES ($1, $2, $3, 80)`,
          [ids.participantId, ids.contestExerciseId, ids.bestSubmission],
        );
        await insertRow(
          legacy,
          `INSERT INTO contest_results (contest_id, contest_participant_id, total_score)
           VALUES ($1, $2, 80)`,
          [ids.contestId, ids.participantId],
        );
      },
      previous,
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('starts participant clocks at the contest start or their registration', async () => {
    const rows = await db.query<
      { id: string; started_at: Date; deadline_at: Date }[]
    >(`SELECT id, started_at, deadline_at FROM contest_participants`);
    const clocks = Object.fromEntries(
      rows.map(({ id, ...clock }) => [id, clock]),
    );

    expect(clocks).toEqual({
      [ids.participantId]: {
        started_at: new Date('2026-01-01T09:00:00Z'),
        deadline_at: new Date('2026-01-01T12:00:00Z'),
      },
      [ids.lateParticipantId]: {
        started_at: new Date('2026-01-01T10:30:00Z'),
        deadline_at: new Date('2026-01-01T12:00:00Z'),
      },
    });
  });

  it('gives existing private contests an invite code', async () => {
    const rows = await db.query<{ id: string; invite_code: string | null }[]>(
      `SELECT id, invite_code FROM contests`,
    );
    const codes = Object.fromEntries(
      rows.map((row) => [row.id, row.invite_code]),
    );

    expect(codes[ids.contestId]).toBeNull();
    expect(codes[ids.privateContestId]).toMatch(/^[0-9a-f]{32}$/);
  });

  it('numbers existing contest submissions in submission order', async () => {
    const rows = await db.query<{ id: string; attempt_number: number }[]>(
      `SELECT id, attempt_number FROM contest_submissions`,
    );
    const attempts = Object.fromEntries(
      rows.map((row) => [row.id, row.attempt_number]),
    );

    expect(attempts).toEqual({
      [ids['2026-01-01T09:10:00Z']]: 1,
      [ids['2026-01-01T09:20:00Z']]: 2,
      [ids['2026-01-01T09:40:00Z']]: 3,
    });
  });

  it('records when best scores were achieved and counts attempts', async () => {
    const [score] = await db.query<Record<string, unknown>[]>(
      `SELECT achieved_at, attempts FROM contest_exercise_scores`,
    );
    const [result] = await db.query<Record<string, unknown>[]>(
      `SELECT last_improved_at FROM contest_results`,
    );

    expect(score).toEqual({
      achieved_at: new Date('2026-01-01T09:20:00Z'),
      attempts: 3,
    });
    expect(result).toEqual({
      last_improved_at: new Date('2026-01-01T09:20:00Z'),
    });
  });

  it('defaults existing contests and exercises', async () => {
    const [contest] = await db.query<Record<string, unknown>[]>(
      `SELECT duration_minutes, submission_limit, late_submission_policy, leaderboard_visibility, scoring_strategy
       FROM contests WHERE id = $1`,
      [ids.contestId],
    );
    const [exercise] = await db.query<Record<string, unknown>[]>(
      `SELECT visibility FROM exercises`,
    );

    expect(contest).toEqual({
      duration_minutes: null,
      submission_limit: null,
      late_submission_policy: 'accept_unscored',
      leaderboard_visibility: 'live',
      scoring_strategy: 'best_submission',
    });
    expect(exercise).toEqual({ visibility: 'public' });
  });

  it('refuses to revert while contests use the published status', async () => {
    await db.query(`UPDATE contests SET status = 'published'`);

    await expect(db.undoLastMigration()).rejects.toThrow(
      '"contests" has rows that use the published status',
    );

    await db.query(`UPDATE contests SET status = 'ended'`);
  });

  it('reverts and restores when participants joined from their first submission', async () => {
    await db.undoLastMigration();

    const rows = await db.query<{ id: string; joined_at: Date | null }[]>(
      `SELECT id, joined_at FROM contest_participants`,
    );
    const joined = Object.fromEntries(
      rows.map((row) => [row.id, row.joined_at]),
    );

    expect(joined).toEqual({
      [ids.participantId]: new Date('2026-01-01T09:10:00Z'),
      [ids.lateParticipantId]: null,
    });
  });
});

describe('contest domain migration with pinned version labels', () => {
  let db: DataSource;

  afterAll(async () => {
    await db?.destroy();
  });

  it('refuses to drop version labels that hold data', async () => {
    db = testDataSource(previous);
    await db.initialize();
    await resetSchema(db);
    await db.runMigrations();

    const { contestExerciseId } = await seedContest(db);
    await db.query(
      `UPDATE contest_exercises SET exercise_version = 'v1' WHERE id = $1`,
      [contestExerciseId],
    );
    await db.destroy();

    db = testDataSource(through);
    await db.initialize();

    await expect(db.runMigrations()).rejects.toThrow(
      '"contest_exercises" has rows that pin version labels',
    );
  });
});
