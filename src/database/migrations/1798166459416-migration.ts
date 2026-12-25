import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798166459416 implements MigrationInterface {
  name = 'Migration1798166459416';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD "time_budget_exhausted" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP COLUMN "time_budget_exhausted"`,
    );
  }
}
