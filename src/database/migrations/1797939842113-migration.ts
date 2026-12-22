import { MigrationInterface, QueryRunner } from 'typeorm';

import { assertNoRowsMatch } from '../migration-guards';

export class Migration1797939842113 implements MigrationInterface {
  name = 'Migration1797939842113';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await assertNoRowsMatch(
      queryRunner,
      'contest_exercises',
      '"exercise_version" IS NOT NULL OR "assessment_profile_version" IS NOT NULL',
      'pin version labels; link them to assessment profile versions before migrating',
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f360322a53c0177215cd9c3fa9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_477dc87cd3b9d2004ddc4718c0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "CHK_413894d9b0d1d3fe3201e1efb8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP COLUMN "exercise_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP COLUMN "assessment_profile_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "visibility" character varying(50) NOT NULL DEFAULT 'public'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "duration_minutes" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "submission_limit" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "late_submission_policy" character varying(50) NOT NULL DEFAULT 'accept_unscored'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "leaderboard_visibility" character varying(50) NOT NULL DEFAULT 'live'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "scoring_strategy" character varying(50) NOT NULL DEFAULT 'best_submission'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD "assessment_profile_version_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "invite_code" character varying(64)`,
    );
    await queryRunner.query(
      `UPDATE "contests" SET "invite_code" = replace(uuid_generate_v4()::text, '-', '') WHERE "visibility" = 'private'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "UQ_d283a631e5894b949460d715c6d" UNIQUE ("invite_code")`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "started_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "deadline_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `UPDATE "contest_participants" SET "started_at" = LEAST(GREATEST("contests"."start_at", "contest_participants"."registered_at"), "contests"."end_at"), "deadline_at" = "contests"."end_at" FROM "contests" WHERE "contests"."id" = "contest_participants"."contest_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ALTER COLUMN "started_at" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ALTER COLUMN "deadline_at" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "joined_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD "attempt_number" integer`,
    );
    await queryRunner.query(
      `UPDATE "contest_submissions" SET "attempt_number" = "numbered"."attempt_number" FROM (SELECT "id", row_number() OVER (PARTITION BY "contest_participant_id", "contest_exercise_id" ORDER BY "submitted_at", "created_at", "id") AS "attempt_number" FROM "contest_submissions") AS "numbered" WHERE "numbered"."id" = "contest_submissions"."id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ALTER COLUMN "attempt_number" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD "is_late" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD "score" numeric(10,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD "scored_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD "achieved_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD "attempts" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" ADD "last_improved_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `UPDATE "contest_exercise_scores" SET "achieved_at" = "submissions"."submitted_at" FROM "submissions" WHERE "submissions"."id" = "contest_exercise_scores"."best_submission_id"`,
    );
    await queryRunner.query(
      `UPDATE "contest_exercise_scores" SET "attempts" = (SELECT count(*) FROM "contest_submissions" WHERE "contest_submissions"."contest_participant_id" = "contest_exercise_scores"."contest_participant_id" AND "contest_submissions"."contest_exercise_id" = "contest_exercise_scores"."contest_exercise_id")`,
    );
    await queryRunner.query(
      `UPDATE "contest_results" SET "last_improved_at" = (SELECT max("achieved_at") FROM "contest_exercise_scores" WHERE "contest_exercise_scores"."contest_participant_id" = "contest_results"."contest_participant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_80d7fd2a85981dd963df4a7529" ON "contest_exercises"  ("assessment_profile_version_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_98bd0a90d5b75a51202df777d6" ON "contest_submissions"  ("contest_participant_id", "contest_exercise_id", "attempt_number") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_12444a1a252036d799414db203" ON "contest_results"  ("contest_id", "total_score", "last_improved_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "CHK_c51635049d387d3d184a1239f0" CHECK ("visibility" IN ('public', 'contest_only'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_62af260dc00677604e533e0593" CHECK ("duration_minutes" IS NULL OR ("duration_minutes" > 0 AND make_interval(mins => "duration_minutes") <= "end_at" - "start_at"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_895ba8886a05dce2290e11252b" CHECK ("submission_limit" IS NULL OR "submission_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_fa9058969fa42ba9c0234889f2" CHECK ("max_participants" IS NULL OR "max_participants" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_dcc1cd57ef77aa48e018dac5df" CHECK ("scoring_strategy" IN ('best_submission'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_f4bc6d553931790c82161efada" CHECK ("leaderboard_visibility" IN ('live', 'after_end', 'hidden'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_e8d15d3ed5b6b4e1ab6173f8d8" CHECK ("late_submission_policy" IN ('accept_unscored', 'reject'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_191e3dcb9ff586fe9b11269bf0" CHECK ("status" IN ('draft', 'published', 'scheduled', 'active', 'ended', 'finalized', 'cancelled'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD CONSTRAINT "CHK_38f2ba20e264ff8856cd2a89e7" CHECK ("scoring_weight" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD CONSTRAINT "CHK_30f6751d2a91e022b507f3cdde" CHECK ("maximum_score" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_3608c324bbe936737f01bd9bfa" CHECK ("visibility" = 'public' OR "invite_code" IS NOT NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD CONSTRAINT "CHK_72ef98d99009a7231c71c72204" CHECK ("deadline_at" >= "started_at")`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "CHK_d152d3db5e4f016716d2719104" CHECK (NOT "is_late" OR "status" IN ('unscored', 'rejected'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "CHK_10e8460e8eed2928af7e90b968" CHECK ("score" IS NULL OR "score" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "CHK_8da5a54cc8366bee8ae8fe759a" CHECK ("attempt_number" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "CHK_4cfa35bdcd1ebd3fd447877037" CHECK ("status" IN ('pending', 'scored', 'unscored', 'rejected'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "CHK_6d0b6fbbf6df94d4105440d54b" CHECK ("best_submission_id" IS NULL OR "achieved_at" IS NOT NULL)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "CHK_2cff129e8cb848e2af4032dec1" CHECK ("attempts" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "CHK_fa03452c317607912e8054d055" CHECK ("score" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" ADD CONSTRAINT "CHK_ca5bd1de455c9f1ee54e2efa10" CHECK ("rank" IS NULL OR "rank" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" ADD CONSTRAINT "CHK_b7e8ee2d537dabb08a842b1499" CHECK ("total_score" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD CONSTRAINT "FK_80d7fd2a85981dd963df4a75295" FOREIGN KEY ("assessment_profile_version_id") REFERENCES "assessment_profile_versions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await assertNoRowsMatch(
      queryRunner,
      'contests',
      `"status" = 'published'`,
      'use the published status',
    );
    await assertNoRowsMatch(
      queryRunner,
      'contest_submissions',
      `"status" = 'unscored'`,
      'use the unscored status',
    );
    await assertNoRowsMatch(
      queryRunner,
      'contest_exercises',
      '"assessment_profile_version_id" IS NOT NULL',
      'link assessment profile versions',
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP CONSTRAINT "FK_80d7fd2a85981dd963df4a75295"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" DROP CONSTRAINT "CHK_b7e8ee2d537dabb08a842b1499"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" DROP CONSTRAINT "CHK_ca5bd1de455c9f1ee54e2efa10"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "CHK_fa03452c317607912e8054d055"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "CHK_2cff129e8cb848e2af4032dec1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "CHK_6d0b6fbbf6df94d4105440d54b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "CHK_4cfa35bdcd1ebd3fd447877037"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "CHK_8da5a54cc8366bee8ae8fe759a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "CHK_10e8460e8eed2928af7e90b968"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "CHK_d152d3db5e4f016716d2719104"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP CONSTRAINT "CHK_72ef98d99009a7231c71c72204"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_3608c324bbe936737f01bd9bfa"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP CONSTRAINT "CHK_30f6751d2a91e022b507f3cdde"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP CONSTRAINT "CHK_38f2ba20e264ff8856cd2a89e7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_191e3dcb9ff586fe9b11269bf0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_e8d15d3ed5b6b4e1ab6173f8d8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_f4bc6d553931790c82161efada"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_dcc1cd57ef77aa48e018dac5df"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_fa9058969fa42ba9c0234889f2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_895ba8886a05dce2290e11252b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "CHK_62af260dc00677604e533e0593"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "CHK_c51635049d387d3d184a1239f0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_12444a1a252036d799414db203"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_98bd0a90d5b75a51202df777d6"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_80d7fd2a85981dd963df4a7529"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" DROP COLUMN "last_improved_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP COLUMN "attempts"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP COLUMN "achieved_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP COLUMN "scored_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP COLUMN "score"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP COLUMN "is_late"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP COLUMN "attempt_number"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "joined_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `UPDATE "contest_participants" SET "joined_at" = (SELECT min("submitted_at") FROM "contest_submissions" WHERE "contest_submissions"."contest_participant_id" = "contest_participants"."id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "deadline_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "started_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "UQ_d283a631e5894b949460d715c6d"`,
    );
    await queryRunner.query(`ALTER TABLE "contests" DROP COLUMN "invite_code"`);
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP COLUMN "assessment_profile_version_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "scoring_strategy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "leaderboard_visibility"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "late_submission_policy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "submission_limit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "duration_minutes"`,
    );
    await queryRunner.query(`ALTER TABLE "exercises" DROP COLUMN "visibility"`);
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD "assessment_profile_version" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD "exercise_version" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "CHK_413894d9b0d1d3fe3201e1efb8" CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'scored'::character varying, 'rejected'::character varying])::text[])))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "CHK_477dc87cd3b9d2004ddc4718c0" CHECK (((status)::text = ANY ((ARRAY['draft'::character varying, 'scheduled'::character varying, 'active'::character varying, 'ended'::character varying, 'finalized'::character varying, 'cancelled'::character varying])::text[])))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f360322a53c0177215cd9c3fa9" ON "contest_submissions" USING btree ("contest_exercise_id", "contest_participant_id") `,
    );
  }
}
