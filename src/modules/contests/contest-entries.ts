import type { EntityManager } from 'typeorm';

import {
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
    AND NOT "entry"."is_late"`;

export async function syncContestEntry(
  manager: EntityManager,
  submissionId: string,
) {
  await manager.query(SYNC_CONTEST_ENTRY, [submissionId, GRADED, NOT_COUNTED]);
}
