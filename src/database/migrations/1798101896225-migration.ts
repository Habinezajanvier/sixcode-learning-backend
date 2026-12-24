import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gives video and interactive lessons a typed `payload`.
 *
 * Lessons already marked video or interactive only have free text in
 * `content`, which cannot be turned into a payload. They become markdown
 * lessons, keeping that text, so the new constraint holds. Reverting does not
 * restore their old content type.
 */
export class Migration1798101896225 implements MigrationInterface {
  name = 'Migration1798101896225';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "lessons" ADD "payload" jsonb`);

    const [{ count }] = (await queryRunner.query(
      `SELECT count(*)::int AS "count" FROM "lessons" WHERE "content_type" <> 'markdown'`,
    )) as { count: number }[];
    if (count > 0) {
      queryRunner.connection.logger.log(
        'warn',
        `Converting ${count} video/interactive lesson(s) without a payload to markdown`,
      );
      await queryRunner.query(
        `UPDATE "lessons" SET "content_type" = 'markdown' WHERE "content_type" <> 'markdown'`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "lessons" ADD CONSTRAINT "CHK_3f9796f8f04d96e2d95ac518bd" CHECK (("content_type" = 'markdown' AND "payload" IS NULL) OR ("content_type" <> 'markdown' AND "payload" IS NOT NULL))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lessons" DROP CONSTRAINT "CHK_3f9796f8f04d96e2d95ac518bd"`,
    );
    await queryRunner.query(`ALTER TABLE "lessons" DROP COLUMN "payload"`);
  }
}
