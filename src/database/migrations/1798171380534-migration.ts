import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1798171380534 implements MigrationInterface {
  name = 'Migration1798171380534';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contest_events" DROP CONSTRAINT "CHK_4dc3bc45c24a414ca0d1eacf3f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD "learning_path_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "disqualified_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD "disqualification_reason" text`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ded8325a88705b5016d0efff73" ON "contests"  ("learning_path_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" ADD CONSTRAINT "CHK_3755139ff17c841b539a15ee95" CHECK ("event_type" IN ('contest_published', 'contest_unpublished', 'contest_cancelled', 'status_changed', 'participant_registered', 'participant_withdrawn', 'participant_disqualified', 'participant_reinstated', 'submission_received', 'score_updated', 'results_finalized'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" ADD CONSTRAINT "FK_ded8325a88705b5016d0efff739" FOREIGN KEY ("learning_path_id") REFERENCES "learning_paths"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contests" DROP CONSTRAINT "FK_ded8325a88705b5016d0efff739"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" DROP CONSTRAINT "CHK_3755139ff17c841b539a15ee95"`,
    );
    await queryRunner.query(
      `DELETE FROM "contest_events" WHERE "event_type" IN ('participant_disqualified', 'participant_reinstated')`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ded8325a88705b5016d0efff73"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "disqualification_reason"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP COLUMN "disqualified_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contests" DROP COLUMN "learning_path_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" ADD CONSTRAINT "CHK_4dc3bc45c24a414ca0d1eacf3f" CHECK (((event_type)::text = ANY ((ARRAY['contest_published'::character varying, 'contest_unpublished'::character varying, 'contest_cancelled'::character varying, 'status_changed'::character varying, 'participant_registered'::character varying, 'participant_withdrawn'::character varying, 'submission_received'::character varying, 'score_updated'::character varying, 'results_finalized'::character varying])::text[])))`,
    );
  }
}
