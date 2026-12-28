import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798440302192 implements MigrationInterface {
  name = 'Migration1798440302192';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "output_purged_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2d454f2720e8c86b562d0f04bd" ON "execution_jobs"  ("completed_at") WHERE "status" = 'succeeded' AND "output_purged_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2d454f2720e8c86b562d0f04bd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "output_purged_at"`,
    );
  }
}
