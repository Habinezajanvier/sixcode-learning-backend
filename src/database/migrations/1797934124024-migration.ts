import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1797934124024 implements MigrationInterface {
  name = 'Migration1797934124024';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "original_name" character varying(255) NOT NULL, "storage_name" character varying(255) NOT NULL, "provider" character varying(32) NOT NULL, "storage_key" character varying(512) NOT NULL, "bucket" character varying(255), "mime_type" character varying(127) NOT NULL, "extension" character varying(16) NOT NULL, "size" bigint NOT NULL, "checksum" character varying(64), "status" character varying(50) NOT NULL DEFAULT 'active', "uploaded_by" character varying(255), "metadata" jsonb, "purged_at" TIMESTAMP WITH TIME ZONE, "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_fbecbece1b332cabffd1ac1ff5" CHECK ("size" >= 0), CONSTRAINT "CHK_8a9166847c76c25687eada009b" CHECK ("status" IN ('active', 'quarantined', 'failed', 'deleted')), CONSTRAINT "PK_6c16b9093a142e0e7613b04a3d9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_63c92c51cd7fd95c2d79d709b6" ON "files"  ("uploaded_by") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_585606b3000d569540e991ff2c" ON "files"  ("status", "updated_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_15f8b7dc44330c554c678143c6" ON "files"  ("provider", "storage_key") `,
    );
    await queryRunner.query(
      `CREATE TABLE "file_attachments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "file_id" uuid NOT NULL, "resource_name" character varying(64) NOT NULL, "entity_type" character varying(64) NOT NULL, "entity_id" uuid NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE, "attached_by" character varying(255), "detached_by" character varying(255), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_bef6575cd7945bc78f9aca1d233" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1c547a37e47385962d0a7e87ee" ON "file_attachments"  ("file_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_71483713f429ed9a6274bd28f9" ON "file_attachments"  ("resource_name", "entity_type", "entity_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_044a68f7016b2edd3989f2d896" ON "file_attachments"  ("file_id", "resource_name", "entity_type", "entity_id") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "file_storage_migrations" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "file_id" uuid NOT NULL, "source_provider" character varying(32) NOT NULL, "source_key" character varying(512) NOT NULL, "source_bucket" character varying(255), "destination_provider" character varying(32) NOT NULL, "destination_key" character varying(512) NOT NULL, "destination_bucket" character varying(255), "status" character varying(50) NOT NULL DEFAULT 'pending', "attempts" integer NOT NULL DEFAULT '0', "max_attempts" integer NOT NULL DEFAULT '5', "last_error" text, "next_attempt_at" TIMESTAMP WITH TIME ZONE, "started_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, "source_deleted_at" TIMESTAMP WITH TIME ZONE, "requested_by" character varying(255), CONSTRAINT "CHK_245c166fe3e0e5f7c95ed10e0a" CHECK ("status" IN ('pending', 'processing', 'completed', 'failed')), CONSTRAINT "PK_1e7fbf2ea8108dda0881ab37bea" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c6cad193e23a3accc66a584462" ON "file_storage_migrations"  ("status", "next_attempt_at") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_717b2cbceabe4e8ba926ea198a" ON "file_storage_migrations"  ("file_id") WHERE "status" IN ('pending', 'processing')`,
    );
    await queryRunner.query(
      `ALTER TABLE "file_attachments" ADD CONSTRAINT "FK_1c547a37e47385962d0a7e87ee7" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "file_storage_migrations" ADD CONSTRAINT "FK_f016514c7f38d0c3a0058edf905" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "file_storage_migrations" DROP CONSTRAINT "FK_f016514c7f38d0c3a0058edf905"`,
    );
    await queryRunner.query(
      `ALTER TABLE "file_attachments" DROP CONSTRAINT "FK_1c547a37e47385962d0a7e87ee7"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_717b2cbceabe4e8ba926ea198a"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c6cad193e23a3accc66a584462"`,
    );
    await queryRunner.query(`DROP TABLE "file_storage_migrations"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_044a68f7016b2edd3989f2d896"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_71483713f429ed9a6274bd28f9"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1c547a37e47385962d0a7e87ee"`,
    );
    await queryRunner.query(`DROP TABLE "file_attachments"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_15f8b7dc44330c554c678143c6"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_585606b3000d569540e991ff2c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_63c92c51cd7fd95c2d79d709b6"`,
    );
    await queryRunner.query(`DROP TABLE "files"`);
  }
}
