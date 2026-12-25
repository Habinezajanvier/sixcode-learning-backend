import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798168869523 implements MigrationInterface {
  name = 'Migration1798168869523';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD "execution_job_id" uuid`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d0e1da3ca09864e176b1a41545" ON "assessment_results"  ("execution_job_id") `,
    );
    await queryRunner.query(
      `UPDATE "assessment_results" "result" SET "execution_job_id" = (SELECT "job"."id" FROM "execution_jobs" "job" WHERE "job"."submission_id" = "result"."submission_id" AND "job"."status" = 'succeeded' AND "job"."completed_at" <= "result"."created_at" ORDER BY "job"."attempt" DESC LIMIT 1)`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "FK_d0e1da3ca09864e176b1a41545b" FOREIGN KEY ("execution_job_id") REFERENCES "execution_jobs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "FK_d0e1da3ca09864e176b1a41545b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d0e1da3ca09864e176b1a41545"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP COLUMN "execution_job_id"`,
    );
  }
}
