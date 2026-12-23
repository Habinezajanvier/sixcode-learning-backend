import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798005625661 implements MigrationInterface {
  name = 'Migration1798005625661';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "available_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "dispatched_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" ADD "compilation_status" character varying(50) NOT NULL DEFAULT 'not_required'`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" ADD "output_truncated" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `UPDATE "execution_runs" SET "compilation_status" = 'failed' WHERE "status" = 'compilation_error'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_678c243ebbdc1434d60b6b75fd" ON "execution_jobs"  ("status", "available_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" ADD CONSTRAINT "CHK_9a5d10e583f12f6b8c0c4abf21" CHECK ("compilation_status" IN ('not_required', 'succeeded', 'failed'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_runs" DROP CONSTRAINT "CHK_9a5d10e583f12f6b8c0c4abf21"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_678c243ebbdc1434d60b6b75fd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" DROP COLUMN "output_truncated"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_runs" DROP COLUMN "compilation_status"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "dispatched_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "available_at"`,
    );
  }
}
