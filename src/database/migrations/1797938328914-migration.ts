import { MigrationInterface, QueryRunner } from 'typeorm';

import { assertTablesEmpty } from '../migration-guards';

export class Migration1797938328914 implements MigrationInterface {
  name = 'Migration1797938328914';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await assertTablesEmpty(queryRunner, [
      'execution_results',
      'execution_jobs',
    ]);
    await queryRunner.query(
      `ALTER TABLE "execution_results" DROP CONSTRAINT "FK_2fff8fc510c932517aa4c352169"`,
    );
    await queryRunner.query(`DROP TABLE "execution_results"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b68b29555282958294eac77671"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d362216e54c26ffa3e564ff00c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_4eb65a0a912483e51960af00e8"`,
    );
    await queryRunner.query(
      `UPDATE "submissions" SET "status" = CASE "status" WHEN 'processing' THEN 'running' WHEN 'completed' THEN 'executed' ELSE "status" END`,
    );
    await queryRunner.query(
      `CREATE TABLE "execution_runs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "execution_job_id" uuid NOT NULL, "test_case_id" uuid, "position" integer NOT NULL, "status" character varying(50) NOT NULL, "stdout" text, "stderr" text, "compile_output" text, "exit_code" integer, "time_ms" integer, "memory_kb" integer, "provider_reference" character varying(255), "error_details" jsonb, CONSTRAINT "CHK_a897507b45a3c1ee384530709e" CHECK ("status" IN ('completed', 'compilation_error', 'runtime_error', 'time_limit_exceeded', 'memory_limit_exceeded', 'output_limit_exceeded', 'internal_error')), CONSTRAINT "PK_7a2c43d68b87a384457fe4d0a62" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ab20d0de784fef824f095efbc6" ON "execution_runs"  ("execution_job_id", "position") `,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "duration"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "exit_code"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "attempt" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "correlation_id" uuid NOT NULL DEFAULT uuid_generate_v4()`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "lease_expires_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "failure_reason" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "error_message" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "context" character varying(50) NOT NULL DEFAULT 'practice'`,
    );
    await queryRunner.query(
      `UPDATE "submissions" SET "context" = 'contest' WHERE "id" IN (SELECT "submission_id" FROM "contest_submissions")`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "attempt_number" integer`,
    );
    await queryRunner.query(
      `UPDATE "submissions" SET "attempt_number" = "numbered"."attempt" FROM (SELECT "id", row_number() OVER (PARTITION BY "learner_reference", "exercise_id" ORDER BY "submitted_at", "created_at", "id") AS "attempt" FROM "submissions") AS "numbered" WHERE "numbered"."id" = "submissions"."id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ALTER COLUMN "attempt_number" SET NOT NULL`,
    );
    await queryRunner.query(
      `INSERT INTO "exercise_progress" ("learner_reference", "exercise_id", "status", "attempts", "last_attempted_at") SELECT "learner_reference", "exercise_id", 'attempted', count(*), max("submitted_at") FROM "submissions" GROUP BY "learner_reference", "exercise_id" ON CONFLICT ("learner_reference", "exercise_id") DO UPDATE SET "attempts" = GREATEST("exercise_progress"."attempts", EXCLUDED."attempts")`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "idempotency_key" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "execution_profile_id" uuid`,
    );
    await queryRunner.query(
      `UPDATE "submissions" SET "execution_profile_id" = "language"."execution_profile_id" FROM "exercise_languages" AS "language" WHERE "language"."exercise_id" = "submissions"."exercise_id" AND "language"."is_default"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "execution_settings" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "assessment_profile_version_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "assessment_settings" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "score" numeric(10,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "max_score" numeric(10,2)`,
    );
    await queryRunner.query(`ALTER TABLE "submissions" ADD "passed" boolean`);
    await queryRunner.query(`ALTER TABLE "submissions" ADD "feedback" text`);
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "failure_reason" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "current_assessment_result_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD "completed_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2cb5730ddd547d59833262eb5e" ON "execution_jobs"  ("correlation_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_e6ecd1bc0a57ca74c7f2748bb1" ON "execution_jobs"  ("submission_id") WHERE "status" IN ('queued', 'running')`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9a446853378d254570bf1c35f2" ON "execution_jobs"  ("status", "lease_expires_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5095b54a75bc51204ba526cc9f" ON "submissions"  ("execution_profile_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8a722faacab88491e231ab65e5" ON "submissions"  ("assessment_profile_version_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_4c746f2d9d3aa127e9197f2b0d" ON "submissions"  ("learner_reference", "idempotency_key") WHERE "idempotency_key" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_9febfaa91bb33ae2dd85b878c5" ON "submissions"  ("learner_reference", "exercise_id", "attempt_number") `,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD CONSTRAINT "CHK_8cabf4221d5158279d077bca45" CHECK ("attempt" >= 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD CONSTRAINT "CHK_a3bc05d2cc89b9e230ff03f9e7" CHECK ("failure_reason" IN ('invalid_job', 'provider_error', 'worker_error', 'infrastructure_timeout'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_c903614c0a0de56c850410fcad" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND "max_score")`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_069bd9668e564fefdf38049490" CHECK ("max_score" IS NULL OR "max_score" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_4bc5eda3ac6011af1781e74eb1" CHECK ("attempt_number" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_d01cf55436b1f26811947e0df5" CHECK ("failure_reason" IN ('provider_error', 'worker_error', 'infrastructure_timeout', 'assessment_error'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_ad04a5dc9429ea00447ecc2c6c" CHECK ("context" IN ('practice', 'contest'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_62959940ba6c888d75bb763869" CHECK ("status" IN ('pending', 'queued', 'running', 'executed', 'assessing', 'awaiting_review', 'accepted', 'rejected', 'failed', 'cancelled'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" ADD CONSTRAINT "FK_e3418085ae027fd4b06fc8bf20e" FOREIGN KEY ("execution_job_id") REFERENCES "execution_jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "FK_5095b54a75bc51204ba526cc9f8" FOREIGN KEY ("execution_profile_id") REFERENCES "execution_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "FK_8a722faacab88491e231ab65e50" FOREIGN KEY ("assessment_profile_version_id") REFERENCES "assessment_profile_versions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "FK_161ca61d668117b1bdc1b701620" FOREIGN KEY ("current_assessment_result_id") REFERENCES "assessment_results"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await assertTablesEmpty(queryRunner, ['execution_runs', 'execution_jobs']);
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "FK_161ca61d668117b1bdc1b701620"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "FK_8a722faacab88491e231ab65e50"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "FK_5095b54a75bc51204ba526cc9f8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" DROP CONSTRAINT "FK_e3418085ae027fd4b06fc8bf20e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_62959940ba6c888d75bb763869"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_ad04a5dc9429ea00447ecc2c6c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_d01cf55436b1f26811947e0df5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_4bc5eda3ac6011af1781e74eb1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_069bd9668e564fefdf38049490"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "CHK_c903614c0a0de56c850410fcad"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP CONSTRAINT "CHK_a3bc05d2cc89b9e230ff03f9e7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP CONSTRAINT "CHK_8cabf4221d5158279d077bca45"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9febfaa91bb33ae2dd85b878c5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4c746f2d9d3aa127e9197f2b0d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8a722faacab88491e231ab65e5"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5095b54a75bc51204ba526cc9f"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9a446853378d254570bf1c35f2"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e6ecd1bc0a57ca74c7f2748bb1"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2cb5730ddd547d59833262eb5e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "completed_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "current_assessment_result_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "failure_reason"`,
    );
    await queryRunner.query(`ALTER TABLE "submissions" DROP COLUMN "feedback"`);
    await queryRunner.query(`ALTER TABLE "submissions" DROP COLUMN "passed"`);
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "max_score"`,
    );
    await queryRunner.query(`ALTER TABLE "submissions" DROP COLUMN "score"`);
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "assessment_settings"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "assessment_profile_version_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "execution_settings"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "execution_profile_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "idempotency_key"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP COLUMN "attempt_number"`,
    );
    await queryRunner.query(`ALTER TABLE "submissions" DROP COLUMN "context"`);
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "error_message"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "lease_expires_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "correlation_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "attempt"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "exit_code" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "duration" integer`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ab20d0de784fef824f095efbc6"`,
    );
    await queryRunner.query(`DROP TABLE "execution_runs"`);
    await queryRunner.query(
      `UPDATE "submissions" SET "status" = CASE WHEN "status" IN ('queued', 'running') THEN 'processing' WHEN "status" IN ('executed', 'assessing', 'awaiting_review', 'accepted', 'rejected') THEN 'completed' WHEN "status" = 'cancelled' THEN 'failed' ELSE "status" END`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "CHK_4eb65a0a912483e51960af00e8" CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'processing'::character varying, 'completed'::character varying, 'failed'::character varying])::text[])))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d362216e54c26ffa3e564ff00c" ON "submissions"  ("learner_reference", "exercise_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b68b29555282958294eac77671" ON "execution_jobs"  ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "execution_results" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "execution_job_id" uuid NOT NULL, "stdout" text, "stderr" text, "error_details" jsonb, "resource_usage" jsonb, CONSTRAINT "UQ_2fff8fc510c932517aa4c352169" UNIQUE ("execution_job_id"), CONSTRAINT "REL_2fff8fc510c932517aa4c35216" UNIQUE ("execution_job_id"), CONSTRAINT "PK_5b8f2d571d33eaafcf1c365640d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_results" ADD CONSTRAINT "FK_2fff8fc510c932517aa4c352169" FOREIGN KEY ("execution_job_id") REFERENCES "execution_jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
