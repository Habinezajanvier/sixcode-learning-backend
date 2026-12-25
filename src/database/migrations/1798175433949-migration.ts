import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798175433949 implements MigrationInterface {
  name = 'Migration1798175433949';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "display_name" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "avatar_seed" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "avatar_url" text`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "avatar_url"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "avatar_seed"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "display_name"`,
    );
  }
}
