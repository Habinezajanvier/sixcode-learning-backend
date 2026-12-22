import { MigrationInterface, QueryRunner } from 'typeorm';

import { assertTablesEmpty } from '../migration-guards';

const RESULT_TABLES = ['test_case_results', 'assessment_results'];

export class Migration1797938044123 implements MigrationInterface {
  name = 'Migration1797938044123';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await assertTablesEmpty(queryRunner, RESULT_TABLES);
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "FK_afdc631a8b3f90ec1c717308baa"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP CONSTRAINT "FK_a8c725fb1d724d872e2405eb885"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_afdc631a8b3f90ec1c717308ba"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5df2760666f939a5e7bff79a5c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_3a866604fbcb8f5c871a2d8177"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_9f7ae59f48924d50584f15d68f"`,
    );
    await queryRunner.query(
      `CREATE TABLE "assessment_profile_versions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "assessment_profile_id" uuid NOT NULL, "version" integer NOT NULL, "checksum" character varying(64) NOT NULL, "snapshot" jsonb NOT NULL, CONSTRAINT "CHK_d411c8d9f11fdf454d565018b8" CHECK ("version" > 0), CONSTRAINT "PK_0972ecbb06dc18124392332afe3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5a1b51c12231b2325d18f98be5" ON "assessment_profile_versions"  ("assessment_profile_id", "checksum") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_d18293801e2fd6189b1cf17c0a" ON "assessment_profile_versions"  ("assessment_profile_id", "version") `,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "assessment_profile_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "expected_result"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "assessment_overrides" jsonb NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "grading_strategy" character varying(50) NOT NULL DEFAULT 'partial'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "passing_percentage" numeric(5,2) NOT NULL DEFAULT '100'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "weighted_test_cases" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "stop_on_first_failure" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "feedback_visibility" character varying(50) NOT NULL DEFAULT 'summary'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "requires_manual_review" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "comparison" jsonb NOT NULL DEFAULT '{"mode": "exact", "caseSensitive": true}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ALTER COLUMN "comparison" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "timeout" integer NOT NULL DEFAULT '60000'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "assessment_profiles"."timeout" IS 'milliseconds'`,
    );
    await queryRunner.query(`ALTER TABLE "test_cases" ADD "input" text`);
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD "expected_output" text`,
    );
    await queryRunner.query(`ALTER TABLE "test_cases" ADD "invocation" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD "expected_result" jsonb`,
    );
    await queryRunner.query(`ALTER TABLE "test_cases" ADD "comparison" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD "is_enabled" boolean NOT NULL DEFAULT true`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD "time_limit" integer`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "test_cases"."time_limit" IS 'milliseconds'`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD "memory_limit" integer`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "test_cases"."memory_limit" IS 'megabytes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "assessment_profile_version_id" uuid NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "grading_strategy" character varying(50) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "max_score" numeric(10,2) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "percentage" numeric(5,2)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "passed" boolean`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "skipped_tests" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "errored_tests" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "failure_reason" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "feedback" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "position" integer NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "failure_reason" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "marks_awarded" numeric(10,2) NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "max_marks" numeric(10,2) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "is_hidden" boolean NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "execution" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ALTER COLUMN "test_case_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_478720015a232d3afa29de9160" ON "assessment_results"  ("assessment_profile_version_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_6dcb9ce22d019a02263dfc917e" ON "test_case_results"  ("assessment_result_id", "test_case_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_886885cbcd1bd0d36dd6a922bb" CHECK ("grading_strategy" <> 'manual' OR "requires_manual_review")`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_ca4a73c8fd31fb085855cc1c2b" CHECK ("timeout" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_f1759a18105dc24f909c7e235a" CHECK ("passing_percentage" BETWEEN 0 AND 100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_7a1554cb719251ee01ddb705c0" CHECK ("feedback_visibility" IN ('score_only', 'summary', 'detailed'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_5bf932a19e66b0211ebc375e6c" CHECK ("grading_strategy" IN ('binary', 'partial', 'manual'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_c98ac366f601e50c299a921fe0" CHECK ("assessment_type" IN ('output_match', 'function', 'test_suite', 'static_analysis', 'custom'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD CONSTRAINT "CHK_bfaab82b2190b7091d0fadfdd0" CHECK ("memory_limit" IS NULL OR "memory_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD CONSTRAINT "CHK_76c4d01c8b0ddae11f4c819be4" CHECK ("time_limit" IS NULL OR "time_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_b15f088b9b9b9e04e695dd4c21" CHECK ("percentage" IS NULL OR "percentage" BETWEEN 0 AND 100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_c2f12b01051be709fdb41b26fd" CHECK ("score" IS NULL OR "score" BETWEEN 0 AND "max_score")`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_23ff8c4f37a6f0fc1d0b41dfa9" CHECK ("max_score" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_84f04dfa8cc182b8af5e599e73" CHECK ("failure_reason" IN ('invalid_submission', 'compilation_error', 'assessment_timeout', 'infrastructure_error'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_ba37801e8d9debe0897832a7a8" CHECK ("grading_strategy" IN ('binary', 'partial', 'manual'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_46ba631ea405cf4b553ebc3f54" CHECK ("status" IN ('pending', 'completed', 'awaiting_review', 'error'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD CONSTRAINT "CHK_c208d8536ad375de6908fa4b62" CHECK ("marks_awarded" BETWEEN 0 AND "max_marks")`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD CONSTRAINT "CHK_cafc57b4505f2b6b2889370e2f" CHECK ("failure_reason" IN ('wrong_answer', 'compilation_error', 'runtime_error', 'time_limit_exceeded', 'memory_limit_exceeded', 'output_limit_exceeded', 'infrastructure_error'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profile_versions" ADD CONSTRAINT "FK_eb92ca465a69946f847b076a6c3" FOREIGN KEY ("assessment_profile_id") REFERENCES "assessment_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "FK_478720015a232d3afa29de91600" FOREIGN KEY ("assessment_profile_version_id") REFERENCES "assessment_profile_versions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await assertTablesEmpty(queryRunner, RESULT_TABLES);
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "FK_478720015a232d3afa29de91600"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profile_versions" DROP CONSTRAINT "FK_eb92ca465a69946f847b076a6c3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP CONSTRAINT "CHK_cafc57b4505f2b6b2889370e2f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP CONSTRAINT "CHK_c208d8536ad375de6908fa4b62"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_46ba631ea405cf4b553ebc3f54"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_ba37801e8d9debe0897832a7a8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_84f04dfa8cc182b8af5e599e73"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_23ff8c4f37a6f0fc1d0b41dfa9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_c2f12b01051be709fdb41b26fd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "CHK_b15f088b9b9b9e04e695dd4c21"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP CONSTRAINT "CHK_76c4d01c8b0ddae11f4c819be4"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP CONSTRAINT "CHK_bfaab82b2190b7091d0fadfdd0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_c98ac366f601e50c299a921fe0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_5bf932a19e66b0211ebc375e6c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_7a1554cb719251ee01ddb705c0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_f1759a18105dc24f909c7e235a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_ca4a73c8fd31fb085855cc1c2b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_886885cbcd1bd0d36dd6a922bb"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6dcb9ce22d019a02263dfc917e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_478720015a232d3afa29de9160"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ALTER COLUMN "test_case_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "execution"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "is_hidden"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "max_marks"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "marks_awarded"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP COLUMN "position"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "feedback"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "failure_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "errored_tests"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "skipped_tests"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "passed"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "percentage"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "max_score"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "grading_strategy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "assessment_profile_version_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "memory_limit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "time_limit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "is_enabled"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "comparison"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "expected_result"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "invocation"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP COLUMN "expected_output"`,
    );
    await queryRunner.query(`ALTER TABLE "test_cases" DROP COLUMN "input"`);
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "timeout"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "comparison"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "requires_manual_review"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "feedback_visibility"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "stop_on_first_failure"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "weighted_test_cases"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "passing_percentage"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "grading_strategy"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP COLUMN "assessment_overrides"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD "expected_result" jsonb`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "assessment_profile_id" uuid NOT NULL`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d18293801e2fd6189b1cf17c0a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5a1b51c12231b2325d18f98be5"`,
    );
    await queryRunner.query(`DROP TABLE "assessment_profile_versions"`);
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "CHK_9f7ae59f48924d50584f15d68f" CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'passed'::character varying, 'failed'::character varying, 'error'::character varying])::text[])))`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_3a866604fbcb8f5c871a2d8177" CHECK (((assessment_type)::text = ANY ((ARRAY['test_suite'::character varying, 'output_match'::character varying, 'static_analysis'::character varying])::text[])))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5df2760666f939a5e7bff79a5c" ON "test_case_results" USING btree ("assessment_result_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_afdc631a8b3f90ec1c717308ba" ON "assessment_results" USING btree ("assessment_profile_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD CONSTRAINT "FK_a8c725fb1d724d872e2405eb885" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "FK_afdc631a8b3f90ec1c717308baa" FOREIGN KEY ("assessment_profile_id") REFERENCES "assessment_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }
}
