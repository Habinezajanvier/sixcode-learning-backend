import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798093416278 implements MigrationInterface {
  name = 'Migration1798093416278';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD "max_test_cases" integer NOT NULL DEFAULT '100'`,
    );
    await queryRunner.query(
      `UPDATE "assessment_profiles" p SET "max_test_cases" = LEAST(1000, t."enabled") FROM (SELECT "assessment_profile_id", count(*) AS "enabled" FROM "test_cases" WHERE "is_enabled" GROUP BY "assessment_profile_id") t WHERE t."assessment_profile_id" = p."id" AND t."enabled" > 100`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" ADD CONSTRAINT "CHK_e307ead40109cde74b3347803e" CHECK ("max_test_cases" BETWEEN 1 AND 1000)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP CONSTRAINT "CHK_e307ead40109cde74b3347803e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_profiles" DROP COLUMN "max_test_cases"`,
    );
  }
}
