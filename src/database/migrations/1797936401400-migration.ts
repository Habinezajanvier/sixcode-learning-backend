import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1797936401400 implements MigrationInterface {
  name = 'Migration1797936401400';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "exercise_languages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "exercise_id" uuid NOT NULL, "execution_profile_id" uuid NOT NULL, "is_default" boolean NOT NULL DEFAULT false, "position" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_b5790df3ae3b70379240a6819e0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e6d220bf3466d8e41bfc743b00" ON "exercise_languages"  ("execution_profile_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ef4915ce1dd98352c4224123cc" ON "exercise_languages"  ("exercise_id") WHERE "is_default" = true`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ca052804e4f3ce399046c3574c" ON "exercise_languages"  ("exercise_id", "execution_profile_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_languages" ADD CONSTRAINT "FK_7d4c38bd71a14c07fa9ce197a0e" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_languages" ADD CONSTRAINT "FK_e6d220bf3466d8e41bfc743b005" FOREIGN KEY ("execution_profile_id") REFERENCES "execution_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `INSERT INTO "exercise_languages" ("exercise_id", "execution_profile_id", "is_default") SELECT "id", "execution_profile_id", true FROM "exercises" WHERE "execution_profile_id" IS NOT NULL`,
    );

    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "FK_617340d1b9a1071bcef4ec18b86"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_617340d1b9a1071bcef4ec18b8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP COLUMN "execution_profile_id"`,
    );

    await queryRunner.query(
      `ALTER TABLE "execution_profiles" RENAME COLUMN "technology" TO "language"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "provider" character varying(50) NOT NULL DEFAULT 'judge0'`,
    );
    await queryRunner.query(
      `UPDATE "execution_profiles" SET "provider" = 'browser' WHERE "runtime_type" = 'browser'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "language_version" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "provider_language_key" character varying(100)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "compile_command" character varying(1000)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "run_command" character varying(1000)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "time_limit" integer`,
    );
    await queryRunner.query(
      `UPDATE "execution_profiles" SET "time_limit" = "timeout"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ALTER COLUMN "time_limit" SET NOT NULL`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "execution_profiles"."time_limit" IS 'milliseconds'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "max_output_size" integer NOT NULL DEFAULT '65536'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "execution_profiles"."max_output_size" IS 'bytes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "max_source_size" integer NOT NULL DEFAULT '262144'`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "execution_profiles"."max_source_size" IS 'bytes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "environment" jsonb NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "network_access" character varying(50) NOT NULL DEFAULT 'disabled'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "sandbox" jsonb NOT NULL DEFAULT '{}'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD "max_retries" integer NOT NULL DEFAULT '2'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_885dca5144e98a9501d6316dfe" ON "execution_profiles"  ("language", "language_version") `,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_8b3492b6fe306990847488fd91" CHECK ("max_retries" BETWEEN 0 AND 10)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_fe17cae715d635586255de2142" CHECK ("max_output_size" > 0 AND "max_source_size" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_e07700c8d871a21a9dd8826bcc" CHECK ("memory_limit" > 0 AND "cpu_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_e52ff102db2a578dd44a33fe21" CHECK ("time_limit" > 0 AND "timeout" >= "time_limit")`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_7ab840128aac6e7732b4b7dc47" CHECK (("runtime_type" = 'browser') = ("provider" = 'browser'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_f18fbb25cd43552b3191a5d384" CHECK ("network_access" IN ('disabled', 'enabled'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" ADD CONSTRAINT "CHK_021277b0821ed835bdbdbf9939" CHECK ("provider" IN ('judge0', 'browser'))`,
    );

    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "input_description" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "output_description" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "samples" jsonb NOT NULL DEFAULT '[]'`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "max_score" numeric(10,2) NOT NULL DEFAULT '100'`,
    );
    await queryRunner.query(`ALTER TABLE "exercises" ADD "time_limit" integer`);
    await queryRunner.query(
      `COMMENT ON COLUMN "exercises"."time_limit" IS 'milliseconds'`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "memory_limit" integer`,
    );
    await queryRunner.query(
      `COMMENT ON COLUMN "exercises"."memory_limit" IS 'megabytes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "CHK_ff5a8c06fdca61e2539f0b96fb" CHECK ("memory_limit" IS NULL OR "memory_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "CHK_fec46265ab0e7b8d7d06a148d2" CHECK ("time_limit" IS NULL OR "time_limit" > 0)`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "CHK_3c38dda21b02b2cbe456e368fe" CHECK ("max_score" > 0)`,
    );

    await queryRunner.query(
      `DROP INDEX "public"."IDX_bda5b4f177c50ae4a954557087"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ebafdea478bcf0f87a6ae35def"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" ADD "exercise_language_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" ADD "is_required" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_17e32418402a122c6fea775f36" ON "exercise_files"  ("exercise_language_id") WHERE "is_entry_point" = true`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_7620d1a0a503ffc290021fa8dc" ON "exercise_files"  ("exercise_id") WHERE "is_entry_point" = true AND "exercise_language_id" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_3d01cde50eb725900bd8d22b8a" ON "exercise_files"  ("exercise_language_id", "file_path") WHERE "exercise_language_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_69007093069fd14c2e471ec2d4" ON "exercise_files"  ("exercise_id", "file_path") WHERE "exercise_language_id" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" ADD CONSTRAINT "FK_9c7181196fa0d4428f6d2132811" FOREIGN KEY ("exercise_language_id") REFERENCES "exercise_languages"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "exercise_files" DROP CONSTRAINT "FK_9c7181196fa0d4428f6d2132811"`,
    );
    await queryRunner.query(
      `DELETE FROM "exercise_files" WHERE "exercise_language_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_69007093069fd14c2e471ec2d4"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3d01cde50eb725900bd8d22b8a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_7620d1a0a503ffc290021fa8dc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_17e32418402a122c6fea775f36"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" DROP COLUMN "is_required"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" DROP COLUMN "exercise_language_id"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ebafdea478bcf0f87a6ae35def" ON "exercise_files"  ("exercise_id", "file_path") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_bda5b4f177c50ae4a954557087" ON "exercise_files"  ("exercise_id") WHERE "is_entry_point" = true`,
    );

    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "CHK_3c38dda21b02b2cbe456e368fe"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "CHK_fec46265ab0e7b8d7d06a148d2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "CHK_ff5a8c06fdca61e2539f0b96fb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP COLUMN "memory_limit"`,
    );
    await queryRunner.query(`ALTER TABLE "exercises" DROP COLUMN "time_limit"`);
    await queryRunner.query(`ALTER TABLE "exercises" DROP COLUMN "max_score"`);
    await queryRunner.query(`ALTER TABLE "exercises" DROP COLUMN "samples"`);
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP COLUMN "output_description"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP COLUMN "input_description"`,
    );

    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_021277b0821ed835bdbdbf9939"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_f18fbb25cd43552b3191a5d384"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_7ab840128aac6e7732b4b7dc47"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_e52ff102db2a578dd44a33fe21"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_e07700c8d871a21a9dd8826bcc"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_fe17cae715d635586255de2142"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP CONSTRAINT "CHK_8b3492b6fe306990847488fd91"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_885dca5144e98a9501d6316dfe"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "max_retries"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "sandbox"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "network_access"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "environment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "max_source_size"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "max_output_size"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "time_limit"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "run_command"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "compile_command"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "provider_language_key"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "language_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" DROP COLUMN "provider"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_profiles" RENAME COLUMN "language" TO "technology"`,
    );

    await queryRunner.query(
      `ALTER TABLE "exercises" ADD "execution_profile_id" uuid`,
    );
    await queryRunner.query(
      `UPDATE "exercises" SET "execution_profile_id" = "language"."execution_profile_id" FROM (SELECT DISTINCT ON ("exercise_id") "exercise_id", "execution_profile_id" FROM "exercise_languages" ORDER BY "exercise_id", "is_default" DESC, "position", "created_at") AS "language" WHERE "language"."exercise_id" = "exercises"."id"`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_617340d1b9a1071bcef4ec18b8" ON "exercises"  ("execution_profile_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "FK_617340d1b9a1071bcef4ec18b86" FOREIGN KEY ("execution_profile_id") REFERENCES "execution_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "exercise_languages" DROP CONSTRAINT "FK_e6d220bf3466d8e41bfc743b005"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_languages" DROP CONSTRAINT "FK_7d4c38bd71a14c07fa9ce197a0e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ca052804e4f3ce399046c3574c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ef4915ce1dd98352c4224123cc"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e6d220bf3466d8e41bfc743b00"`,
    );
    await queryRunner.query(`DROP TABLE "exercise_languages"`);
  }
}
