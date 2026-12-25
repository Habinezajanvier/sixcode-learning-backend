import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798170316949 implements MigrationInterface {
  name = 'Migration1798170316949';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contest_events" DROP CONSTRAINT "CHK_02e90f31f018516b38da196715"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" ADD CONSTRAINT "CHK_4dc3bc45c24a414ca0d1eacf3f" CHECK ("event_type" IN ('contest_published', 'contest_unpublished', 'contest_cancelled', 'status_changed', 'participant_registered', 'participant_withdrawn', 'submission_received', 'score_updated', 'results_finalized'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contest_events" DROP CONSTRAINT "CHK_4dc3bc45c24a414ca0d1eacf3f"`,
    );
    await queryRunner.query(
      `DELETE FROM "contest_events" WHERE "event_type" IN ('contest_published', 'contest_unpublished', 'contest_cancelled', 'status_changed')`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" ADD CONSTRAINT "CHK_02e90f31f018516b38da196715" CHECK (((event_type)::text = ANY ((ARRAY['participant_registered'::character varying, 'participant_withdrawn'::character varying, 'submission_received'::character varying, 'score_updated'::character varying, 'results_finalized'::character varying])::text[])))`,
    );
  }
}
