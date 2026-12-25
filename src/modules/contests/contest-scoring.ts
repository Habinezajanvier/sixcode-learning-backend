import type { EntityManager } from 'typeorm';

import {
  ContestParticipantStatus,
  ContestSubmissionStatus,
  SubmissionStatus,
} from '@/common/constants.common';

export const GRADED = [SubmissionStatus.ACCEPTED, SubmissionStatus.REJECTED];
export const NOT_COUNTED = [
  SubmissionStatus.FAILED,
  SubmissionStatus.CANCELLED,
];

const SYNC_CONTEST_ENTRY = `
  UPDATE "contest_submissions" AS "entry" SET
    "status" = CASE
      WHEN "submission"."status" = ANY($2) THEN '${ContestSubmissionStatus.SCORED}'
      WHEN "submission"."status" = ANY($3) THEN '${ContestSubmissionStatus.REJECTED}'
      ELSE '${ContestSubmissionStatus.PENDING}'
    END,
    "score" = CASE
      WHEN "submission"."status" = ANY($2)
        THEN ROUND("submission"."score" / "submission"."max_score" * "contestExercise"."maximum_score", 2)
    END,
    "scored_at" = CASE WHEN "submission"."status" = ANY($2) THEN now() END
  FROM "submissions" AS "submission", "contest_exercises" AS "contestExercise"
  WHERE "entry"."submission_id" = $1
    AND "submission"."id" = "entry"."submission_id"
    AND "contestExercise"."id" = "entry"."contest_exercise_id"
    AND NOT "entry"."is_late"
  RETURNING "entry"."status", "entry"."contest_id", "entry"."contest_participant_id", "entry"."contest_exercise_id"`;

export const LEADERBOARD_CHANNEL = 'contest_leaderboard';

const LOCK_CONTEST_SCORES = `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`;

const SCORE_EXERCISE = `
  INSERT INTO "contest_exercise_scores"
    ("contest_participant_id", "contest_exercise_id", "score", "best_submission_id", "achieved_at", "attempts")
  SELECT $1, $2, COALESCE("best"."score", 0), "best"."submission_id", "best"."submitted_at",
    (SELECT COUNT(*) FROM "contest_submissions"
      WHERE "contest_participant_id" = $1 AND "contest_exercise_id" = $2
        AND "status" IN ('${ContestSubmissionStatus.PENDING}', '${ContestSubmissionStatus.SCORED}'))
  FROM (SELECT 1) AS "one"
  LEFT JOIN LATERAL (
    SELECT "score", "submission_id", "submitted_at" FROM "contest_submissions"
    WHERE "contest_participant_id" = $1 AND "contest_exercise_id" = $2
      AND "status" = '${ContestSubmissionStatus.SCORED}'
    ORDER BY "score" DESC, "submitted_at" ASC
    LIMIT 1
  ) AS "best" ON TRUE
  ON CONFLICT ("contest_participant_id", "contest_exercise_id") DO UPDATE SET
    "score" = EXCLUDED."score",
    "best_submission_id" = EXCLUDED."best_submission_id",
    "achieved_at" = EXCLUDED."achieved_at",
    "attempts" = EXCLUDED."attempts",
    "updated_at" = now()`;

const TOTAL_PARTICIPANT = `
  INSERT INTO "contest_results"
    ("contest_id", "contest_participant_id", "total_score", "last_improved_at", "exercises_completed", "total_submissions")
  SELECT $1, $2,
    COALESCE(ROUND(SUM("score"."score" * "contestExercise"."scoring_weight"), 2), 0),
    MAX("score"."achieved_at") FILTER (WHERE "score"."score" > 0),
    COUNT(*) FILTER (WHERE "score"."score" >= "contestExercise"."maximum_score"),
    COALESCE(SUM("score"."attempts"), 0)
  FROM "contest_exercise_scores" AS "score"
  INNER JOIN "contest_exercises" AS "contestExercise" ON "contestExercise"."id" = "score"."contest_exercise_id"
  WHERE "score"."contest_participant_id" = $2
  ON CONFLICT ("contest_participant_id") DO UPDATE SET
    "total_score" = EXCLUDED."total_score",
    "last_improved_at" = EXCLUDED."last_improved_at",
    "exercises_completed" = EXCLUDED."exercises_completed",
    "total_submissions" = EXCLUDED."total_submissions",
    "updated_at" = now()`;

const RANK_CONTEST = `
  UPDATE "contest_results" AS "result" SET "rank" = "ranked"."rank", "updated_at" = now()
  FROM (
    SELECT "result"."id",
      CASE WHEN "participant"."status" = '${ContestParticipantStatus.DISQUALIFIED}' THEN NULL
        ELSE RANK() OVER (
          PARTITION BY "participant"."status" = '${ContestParticipantStatus.DISQUALIFIED}'
          ORDER BY "result"."total_score" DESC, "result"."last_improved_at" ASC NULLS LAST
        )
      END AS "rank"
    FROM "contest_results" AS "result"
    INNER JOIN "contest_participants" AS "participant" ON "participant"."id" = "result"."contest_participant_id"
    WHERE "result"."contest_id" = $1
  ) AS "ranked"
  WHERE "result"."id" = "ranked"."id" AND "result"."rank" IS DISTINCT FROM "ranked"."rank"`;

const FINALIZE_RESULTS = `
  UPDATE "contest_results" SET "finalized_at" = now(), "updated_at" = now()
  WHERE "contest_id" = $1`;

const FINALIZE_PARTICIPANTS = `
  UPDATE "contest_participants" AS "participant" SET
    "final_score" = "result"."total_score",
    "final_rank" = "result"."rank",
    "updated_at" = now()
  FROM "contest_results" AS "result"
  WHERE "result"."contest_participant_id" = "participant"."id"
    AND "participant"."contest_id" = $1`;

interface ScoredEntry {
  status: ContestSubmissionStatus;
  contest_id: string;
  contest_participant_id: string;
  contest_exercise_id: string;
}

export async function syncContestEntry(
  manager: EntityManager,
  submissionId: string,
) {
  const [entries] = await manager.query<[ScoredEntry[], number]>(
    SYNC_CONTEST_ENTRY,
    [submissionId, GRADED, NOT_COUNTED],
  );
  const [entry] = entries;
  if (!entry || entry.status === ContestSubmissionStatus.PENDING) return;

  await lockContestScores(manager, entry.contest_id);
  await manager.query(SCORE_EXERCISE, [
    entry.contest_participant_id,
    entry.contest_exercise_id,
  ]);
  await manager.query(TOTAL_PARTICIPANT, [
    entry.contest_id,
    entry.contest_participant_id,
  ]);
  await manager.query(RANK_CONTEST, [entry.contest_id]);
  await announceLeaderboard(manager, entry.contest_id);
}

export async function rankContest(manager: EntityManager, contestId: string) {
  await lockContestScores(manager, contestId);
  await manager.query(RANK_CONTEST, [contestId]);
  await announceLeaderboard(manager, contestId);
}

export async function finalizeContestResults(
  manager: EntityManager,
  contestId: string,
) {
  await rankContest(manager, contestId);
  await manager.query(FINALIZE_RESULTS, [contestId]);
  await manager.query(FINALIZE_PARTICIPANTS, [contestId]);
}

export async function lockContestScores(
  manager: EntityManager,
  contestId: string,
) {
  await manager.query(LOCK_CONTEST_SCORES, [contestId]);
}

export async function announceLeaderboard(
  manager: EntityManager,
  contestId: string,
) {
  await manager.query(`SELECT pg_notify($1, $2)`, [
    LEADERBOARD_CHANNEL,
    contestId,
  ]);
}
