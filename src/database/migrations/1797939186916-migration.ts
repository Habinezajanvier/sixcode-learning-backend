import { MigrationInterface, QueryRunner } from 'typeorm';

import { assertTablesEmpty } from '../migration-guards';

export class Migration1797939186916 implements MigrationInterface {
  name = 'Migration1797939186916';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "manual_reviews" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "submission_id" uuid NOT NULL, "assessment_result_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'pending', "reviewer_reference" character varying(255), "awarded_score" numeric(10,2), "max_score" numeric(10,2) NOT NULL, "comments" text, "reviewed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_8e04de0145cb8a02afae2509e6" CHECK ("status" <> 'completed' OR ("awarded_score" IS NOT NULL AND "reviewer_reference" IS NOT NULL AND "reviewed_at" IS NOT NULL)), CONSTRAINT "CHK_9364676c742d0644ef759aa146" CHECK ("awarded_score" IS NULL OR "awarded_score" BETWEEN 0 AND "max_score"), CONSTRAINT "CHK_70d74f57e3958488e70bd37a82" CHECK ("max_score" > 0), CONSTRAINT "CHK_57d48b1226050f7ef424e395cd" CHECK ("status" IN ('pending', 'completed', 'cancelled')), CONSTRAINT "PK_a47b5668dd7226297d1957405d3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2a0aabbcfb1996fb65899337c1" ON "manual_reviews"  ("submission_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5d09339d59de6aac22de8eadbc" ON "manual_reviews"  ("reviewer_reference") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_aa8a9c60a058d38354d2839af5" ON "manual_reviews"  ("status", "created_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_c485d9af8de782bca75e856d96" ON "manual_reviews"  ("assessment_result_id") WHERE "status" <> 'cancelled'`,
    );
    await queryRunner.query(
      `CREATE TABLE "score_adjustments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "submission_id" uuid NOT NULL, "assessment_result_id" uuid, "previous_score" numeric(10,2), "new_score" numeric(10,2) NOT NULL, "max_score" numeric(10,2) NOT NULL, "reason" text NOT NULL, "adjusted_by" character varying(255) NOT NULL, CONSTRAINT "CHK_ec2f2afcfb703f8863f0d12582" CHECK (length(trim("reason")) > 0), CONSTRAINT "CHK_96dc2484166be72c1c8bec6ac6" CHECK ("new_score" BETWEEN 0 AND "max_score"), CONSTRAINT "CHK_69456bbb6588b5efa6e7191c03" CHECK ("previous_score" IS NULL OR "previous_score" BETWEEN 0 AND "max_score"), CONSTRAINT "CHK_982e7dc684f51f790650fe22dd" CHECK ("max_score" > 0), CONSTRAINT "PK_1eabb2e5f8ac1aa34a9a9b85c37" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6e4576d029672b7755203d9044" ON "score_adjustments"  ("assessment_result_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9ce5b55f446ecca847bfee3b7e" ON "score_adjustments"  ("submission_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "score_precision" integer NOT NULL DEFAULT '2'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "rounding_mode" character varying(50) NOT NULL DEFAULT 'half_up'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_9c8ace10553feca999c87811dd" CHECK ("score_precision" BETWEEN 0 AND 2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_97a24410ae97dad175e3c92b3b" CHECK ("rounding_mode" IN ('half_up', 'down', 'up'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "manual_reviews" ADD CONSTRAINT "FK_2a0aabbcfb1996fb65899337c10" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "manual_reviews" ADD CONSTRAINT "FK_54f4395ce04d3ad9bb4f589cd20" FOREIGN KEY ("assessment_result_id") REFERENCES "assessment_results"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" ADD CONSTRAINT "FK_e51fa8e62e830448fd3a20efcb4" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" ADD CONSTRAINT "FK_6e4576d029672b7755203d90445" FOREIGN KEY ("assessment_result_id") REFERENCES "assessment_results"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await assertTablesEmpty(queryRunner, [
      'score_adjustments',
      'manual_reviews',
    ]);
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" DROP CONSTRAINT "FK_6e4576d029672b7755203d90445"`,
    );
    await queryRunner.query(
      `ALTER TABLE "score_adjustments" DROP CONSTRAINT "FK_e51fa8e62e830448fd3a20efcb4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "manual_reviews" DROP CONSTRAINT "FK_54f4395ce04d3ad9bb4f589cd20"`,
    );
    await queryRunner.query(
      `ALTER TABLE "manual_reviews" DROP CONSTRAINT "FK_2a0aabbcfb1996fb65899337c10"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_97a24410ae97dad175e3c92b3b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_9c8ace10553feca999c87811dd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "rounding_mode"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "score_precision"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9ce5b55f446ecca847bfee3b7e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6e4576d029672b7755203d9044"`,
    );
    await queryRunner.query(`DROP TABLE "score_adjustments"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c485d9af8de782bca75e856d96"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_aa8a9c60a058d38354d2839af5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5d09339d59de6aac22de8eadbc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2a0aabbcfb1996fb65899337c1"`,
    );
    await queryRunner.query(`DROP TABLE "manual_reviews"`);
  }
}
