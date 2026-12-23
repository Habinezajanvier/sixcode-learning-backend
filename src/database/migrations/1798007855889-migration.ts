import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798007855889 implements MigrationInterface {
  name = 'Migration1798007855889';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `WITH queued AS (
         INSERT INTO "execution_jobs" ("submission_id", "execution_profile_id", "attempt", "idempotency_key")
         SELECT s."id", s."execution_profile_id", 1, s."id" || ':1'
         FROM "submissions" s
         WHERE s."status" = 'pending'
           AND s."execution_profile_id" IS NOT NULL
           AND s."execution_settings" IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM "execution_jobs" j WHERE j."submission_id" = s."id")
         RETURNING "submission_id"
       )
       UPDATE "submissions" SET "status" = 'queued', "updated_at" = now()
       WHERE "id" IN (SELECT "submission_id" FROM queued)`,
    );
  }

  public async down(): Promise<void> {}
}
