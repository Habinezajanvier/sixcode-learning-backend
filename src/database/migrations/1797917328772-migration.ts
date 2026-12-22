import { MigrationInterface, QueryRunner } from 'typeorm';

export class Migration1797917328772 implements MigrationInterface {
  name = 'Migration1797917328772';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "execution_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "name" character varying(255) NOT NULL, "runtime_type" character varying(50) NOT NULL, "technology" character varying(100) NOT NULL, "execution_mode" character varying(50) NOT NULL, "entry_point" character varying(500), "timeout" integer NOT NULL, "memory_limit" integer NOT NULL, "cpu_limit" integer NOT NULL, "configuration" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "UQ_fec8a0d80afe22bae6776addcd3" UNIQUE ("name"), CONSTRAINT "CHK_9f74dbe79f56e7240b6e91af94" CHECK ("execution_mode" IN ('batch', 'interactive')), CONSTRAINT "CHK_bd205809536136c5b089f9e467" CHECK ("runtime_type" IN ('container', 'browser')), CONSTRAINT "PK_34efa63b87634d8806d2d107460" PRIMARY KEY ("id")); COMMENT ON COLUMN "execution_profiles"."timeout" IS 'milliseconds'; COMMENT ON COLUMN "execution_profiles"."memory_limit" IS 'megabytes'; COMMENT ON COLUMN "execution_profiles"."cpu_limit" IS 'millicores'`,
    );
    await queryRunner.query(
      `CREATE TABLE "execution_jobs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "submission_id" uuid NOT NULL, "execution_profile_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'queued', "started_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, "duration" integer, "exit_code" integer, "idempotency_key" character varying(255) NOT NULL, CONSTRAINT "UQ_6900ab6e2d0bbab6e87db72af82" UNIQUE ("idempotency_key"), CONSTRAINT "CHK_fb4bf235f3603a877ed76f07aa" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed', 'timed_out', 'cancelled')), CONSTRAINT "PK_2fe3a7dc112ab699817645ed710" PRIMARY KEY ("id")); COMMENT ON COLUMN "execution_jobs"."duration" IS 'milliseconds'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3c27a344578024c6bb93ee7453" ON "execution_jobs"  ("submission_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_dffb399352c142aee29ac980dd" ON "execution_jobs"  ("execution_profile_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_b68b29555282958294eac77671" ON "execution_jobs"  ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "execution_results" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "execution_job_id" uuid NOT NULL, "stdout" text, "stderr" text, "error_details" jsonb, "resource_usage" jsonb, CONSTRAINT "UQ_2fff8fc510c932517aa4c352169" UNIQUE ("execution_job_id"), CONSTRAINT "REL_2fff8fc510c932517aa4c35216" UNIQUE ("execution_job_id"), CONSTRAINT "PK_5b8f2d571d33eaafcf1c365640d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "learning_paths" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "title" character varying(255) NOT NULL, "description" text, "difficulty" character varying(50) NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'draft', CONSTRAINT "CHK_7d2fa4cf1846cbbc1e0a75e5ed" CHECK ("status" IN ('draft', 'published', 'archived')), CONSTRAINT "CHK_5e1ea337562080fc3408055e16" CHECK ("difficulty" IN ('beginner', 'intermediate', 'advanced')), CONSTRAINT "PK_2f073530d2af4a865296c06274c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d88483ebf3c23e6dc86f17f457" ON "learning_paths"  ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "courses" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "learning_path_id" uuid NOT NULL, "title" character varying(255) NOT NULL, "description" text, "position" integer NOT NULL DEFAULT '0', "status" character varying(50) NOT NULL DEFAULT 'draft', CONSTRAINT "CHK_a07f7436082a5de6356670cee9" CHECK ("status" IN ('draft', 'published', 'archived')), CONSTRAINT "PK_3f70a487cc718ad8eda4e6d58c9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_61dc875e7ef5c73d3eca0feeef" ON "courses"  ("learning_path_id", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "modules" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "course_id" uuid NOT NULL, "title" character varying(255) NOT NULL, "description" text, "position" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_7dbefd488bd96c5bf31f0ce0c95" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2917f6d45df2765215455afa69" ON "modules"  ("course_id", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "lessons" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "module_id" uuid NOT NULL, "title" character varying(255) NOT NULL, "content" text, "content_type" character varying(50) NOT NULL DEFAULT 'markdown', "position" integer NOT NULL DEFAULT '0', "estimated_duration" integer, CONSTRAINT "CHK_e03bceddb77ccc1f3d8bc1b7c9" CHECK ("content_type" IN ('markdown', 'video', 'interactive')), CONSTRAINT "PK_9b9a8d455cac672d262d7275730" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_3615a9216830f639fb4d812b36" ON "lessons"  ("module_id", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "exercises" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "module_id" uuid NOT NULL, "lesson_id" uuid, "title" character varying(255) NOT NULL, "description" text, "instructions" text, "difficulty" character varying(50) NOT NULL, "exercise_type" character varying(50) NOT NULL DEFAULT 'coding', "execution_profile_id" uuid, "assessment_profile_id" uuid, "position" integer NOT NULL DEFAULT '0', "status" character varying(50) NOT NULL DEFAULT 'draft', CONSTRAINT "CHK_651c3d429cd626955ea0465700" CHECK ("status" IN ('draft', 'published', 'archived')), CONSTRAINT "CHK_22972747886625d6407d59fafb" CHECK ("exercise_type" IN ('coding', 'project', 'debugging')), CONSTRAINT "CHK_be278eacbb06becd3eefd61e8f" CHECK ("difficulty" IN ('beginner', 'intermediate', 'advanced')), CONSTRAINT "PK_c4c46f5fa89a58ba7c2d894e3c3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_26718d98059c38459d2c64ec82" ON "exercises"  ("lesson_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_617340d1b9a1071bcef4ec18b8" ON "exercises"  ("execution_profile_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f00e48a848687046ff94b35b8e" ON "exercises"  ("assessment_profile_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6266a4e55c94c853d2a453fa7e" ON "exercises"  ("module_id", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "exercise_files" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "exercise_id" uuid NOT NULL, "file_path" character varying(500) NOT NULL, "content" text NOT NULL DEFAULT '', "language" character varying(50), "is_entry_point" boolean NOT NULL DEFAULT false, "is_read_only" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_d23a78900350466915e2379fd06" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_bda5b4f177c50ae4a954557087" ON "exercise_files"  ("exercise_id") WHERE "is_entry_point" = true`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_ebafdea478bcf0f87a6ae35def" ON "exercise_files"  ("exercise_id", "file_path") `,
    );
    await queryRunner.query(
      `CREATE TABLE "submissions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "exercise_id" uuid NOT NULL, "learner_reference" character varying(255) NOT NULL, "source_snapshot" jsonb NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'pending', "submitted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_4eb65a0a912483e51960af00e8" CHECK ("status" IN ('pending', 'processing', 'completed', 'failed')), CONSTRAINT "PK_10b3be95b8b2fb1e482e07d706b" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f25cc2ef74e4af1f62f2b2b369" ON "submissions"  ("exercise_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d4842916487f15fcca89b1a918" ON "submissions"  ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_d362216e54c26ffa3e564ff00c" ON "submissions"  ("learner_reference", "exercise_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "assessment_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "name" character varying(255) NOT NULL, "assessment_type" character varying(50) NOT NULL, "configuration" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "UQ_4cc5e722bf6cedefb1267070e0a" UNIQUE ("name"), CONSTRAINT "CHK_3a866604fbcb8f5c871a2d8177" CHECK ("assessment_type" IN ('test_suite', 'output_match', 'static_analysis')), CONSTRAINT "PK_764ec16ce665bbf4029080fc03c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "test_cases" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "assessment_profile_id" uuid NOT NULL, "title" character varying(255) NOT NULL, "description" text, "test_type" character varying(50) NOT NULL, "configuration" jsonb NOT NULL DEFAULT '{}', "is_hidden" boolean NOT NULL DEFAULT false, "weight" numeric(6,2) NOT NULL DEFAULT '1', "position" integer NOT NULL DEFAULT '0', CONSTRAINT "CHK_a746c95765966d1b405cc8ed58" CHECK ("weight" >= 0), CONSTRAINT "CHK_a429c56cab77819423edd41701" CHECK ("test_type" IN ('unit', 'integration', 'output', 'static')), CONSTRAINT "PK_39eb2dc90c54d7a036b015f05c4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6e70c2f764c42fc97eb05d83f5" ON "test_cases"  ("assessment_profile_id", "position") `,
    );
    await queryRunner.query(
      `CREATE TABLE "assessment_results" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "submission_id" uuid NOT NULL, "assessment_profile_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'pending', "score" numeric(10,2), "total_tests" integer NOT NULL DEFAULT '0', "passed_tests" integer NOT NULL DEFAULT '0', "failed_tests" integer NOT NULL DEFAULT '0', "completed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_9f7ae59f48924d50584f15d68f" CHECK ("status" IN ('pending', 'passed', 'failed', 'error')), CONSTRAINT "PK_5907c861a69b7bf628090784637" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_34a857e07eeb0899333a0fa33e" ON "assessment_results"  ("submission_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_afdc631a8b3f90ec1c717308ba" ON "assessment_results"  ("assessment_profile_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "test_case_results" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "assessment_result_id" uuid NOT NULL, "test_case_id" uuid, "status" character varying(50) NOT NULL, "actual_result" jsonb, "expected_result" jsonb, "message" text, CONSTRAINT "CHK_e98f2a65987ff401f740610d70" CHECK ("status" IN ('passed', 'failed', 'error', 'skipped')), CONSTRAINT "PK_d5fdc2fcb8b5b14d9e9bbd2b511" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5df2760666f939a5e7bff79a5c" ON "test_case_results"  ("assessment_result_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_a8c725fb1d724d872e2405eb88" ON "test_case_results"  ("test_case_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contests" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "title" character varying(255) NOT NULL, "description" text, "instructions" text, "start_at" TIMESTAMP WITH TIME ZONE NOT NULL, "end_at" TIMESTAMP WITH TIME ZONE NOT NULL, "registration_start_at" TIMESTAMP WITH TIME ZONE, "registration_end_at" TIMESTAMP WITH TIME ZONE, "status" character varying(50) NOT NULL DEFAULT 'draft', "visibility" character varying(50) NOT NULL DEFAULT 'public', "max_participants" integer, "scoring_configuration" jsonb NOT NULL DEFAULT '{}', "ranking_configuration" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "CHK_512832b684b226c1922b768afb" CHECK ("end_at" > "start_at"), CONSTRAINT "CHK_7307615f85227bf273f66e407e" CHECK ("visibility" IN ('public', 'private')), CONSTRAINT "CHK_477dc87cd3b9d2004ddc4718c0" CHECK ("status" IN ('draft', 'scheduled', 'active', 'ended', 'finalized', 'cancelled')), CONSTRAINT "PK_0b8012f5cf6f444a52179e1227a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_31732682d59a0a592b1cbcc987" ON "contests"  ("start_at") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_599c2d45b92f3aca0cbb687a86" ON "contests"  ("status") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_exercises" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_id" uuid NOT NULL, "exercise_id" uuid NOT NULL, "exercise_version" character varying(50), "assessment_profile_version" character varying(50), "maximum_score" numeric(10,2) NOT NULL DEFAULT '100', "position" integer NOT NULL DEFAULT '0', "scoring_weight" numeric(6,2) NOT NULL DEFAULT '1', "configuration" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "PK_fddf68d82c5c988572d813530ac" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_8606c0e78911eb28e7fb32bd0d" ON "contest_exercises"  ("exercise_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_406f087ced52ccc0335c3b9a73" ON "contest_exercises"  ("contest_id", "exercise_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_participants" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_id" uuid NOT NULL, "learner_reference" character varying(255) NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'registered', "registered_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "joined_at" TIMESTAMP WITH TIME ZONE, "final_score" numeric(10,2), "final_rank" integer, CONSTRAINT "CHK_2c50216736353913add53e3225" CHECK ("status" IN ('registered', 'active', 'withdrawn', 'disqualified')), CONSTRAINT "PK_aa049e7b688ddb700cc10895714" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_55ddd4dfca3e222d04900e5530" ON "contest_participants"  ("contest_id", "learner_reference") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_submissions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_id" uuid NOT NULL, "contest_exercise_id" uuid NOT NULL, "contest_participant_id" uuid NOT NULL, "submission_id" uuid NOT NULL, "submitted_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "status" character varying(50) NOT NULL DEFAULT 'pending', CONSTRAINT "UQ_6158d5e0abc105487bfe5a4ff9f" UNIQUE ("submission_id"), CONSTRAINT "REL_6158d5e0abc105487bfe5a4ff9" UNIQUE ("submission_id"), CONSTRAINT "CHK_413894d9b0d1d3fe3201e1efb8" CHECK ("status" IN ('pending', 'scored', 'rejected')), CONSTRAINT "PK_789ab58133ea7a54640f6588848" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_cdedd241911ab85d4810cdf612" ON "contest_submissions"  ("contest_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f360322a53c0177215cd9c3fa9" ON "contest_submissions"  ("contest_participant_id", "contest_exercise_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_exercise_scores" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_participant_id" uuid NOT NULL, "contest_exercise_id" uuid NOT NULL, "best_submission_id" uuid, "score" numeric(10,2) NOT NULL DEFAULT '0', CONSTRAINT "PK_7872dd8f443d52fcc9f5dc5e4f6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_08a46cdffe44f936d6acc55685" ON "contest_exercise_scores"  ("contest_exercise_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_62dfb702580735b19d88b0d149" ON "contest_exercise_scores"  ("contest_participant_id", "contest_exercise_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_results" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_id" uuid NOT NULL, "contest_participant_id" uuid NOT NULL, "total_score" numeric(10,2) NOT NULL DEFAULT '0', "rank" integer, "exercises_completed" integer NOT NULL DEFAULT '0', "total_submissions" integer NOT NULL DEFAULT '0', "penalty" numeric(10,2) NOT NULL DEFAULT '0', "finalized_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_633b072c38f6dcbcb1815ab6961" UNIQUE ("contest_participant_id"), CONSTRAINT "REL_633b072c38f6dcbcb1815ab696" UNIQUE ("contest_participant_id"), CONSTRAINT "PK_2be1238f98d674f0d31e1ecc884" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_335d4f85964e42a68757da476d" ON "contest_results"  ("contest_id", "rank") `,
    );
    await queryRunner.query(
      `CREATE TABLE "contest_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "contest_id" uuid NOT NULL, "event_type" character varying(50) NOT NULL, "event_data" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "CHK_02e90f31f018516b38da196715" CHECK ("event_type" IN ('participant_registered', 'participant_withdrawn', 'submission_received', 'score_updated', 'results_finalized')), CONSTRAINT "PK_2d3f971dcb27d804a28c6142920" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_56c9165604e5bde38b09ee6c95" ON "contest_events"  ("contest_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "enrollments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "learner_reference" character varying(255) NOT NULL, "learning_path_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'active', "enrolled_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "last_activity_at" TIMESTAMP WITH TIME ZONE, "completed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_a8e97daa80e132d7960cd40f17" CHECK ("status" IN ('active', 'completed', 'dropped')), CONSTRAINT "PK_7c0f752f9fb68bf6ed7367ab00f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fd63309ff655e32a9a709e3a4f" ON "enrollments"  ("learning_path_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_0bc0010dd91ba438173cf348a0" ON "enrollments"  ("learner_reference", "learning_path_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "lesson_progress" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "learner_reference" character varying(255) NOT NULL, "lesson_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'in_progress', "started_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "completed_at" TIMESTAMP WITH TIME ZONE, "last_accessed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_a5c1ad41601b1ccee151f8f4eb" CHECK ("status" IN ('in_progress', 'completed')), CONSTRAINT "PK_e6223ebbc5f8f5fce40e0193de1" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_980e74721039ebe210fee2eeca" ON "lesson_progress"  ("lesson_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_229b053ab9885b1572a23eb6c3" ON "lesson_progress"  ("learner_reference", "lesson_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE "exercise_progress" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "learner_reference" character varying(255) NOT NULL, "exercise_id" uuid NOT NULL, "status" character varying(50) NOT NULL DEFAULT 'attempted', "attempts" integer NOT NULL DEFAULT '0', "best_score" numeric(10,2), "best_submission_id" uuid, "last_attempted_at" TIMESTAMP WITH TIME ZONE, "passed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_ed3c25f2d5c19559c73734f064" CHECK ("status" IN ('attempted', 'passed')), CONSTRAINT "PK_409c14aeafab88de90cddf765c2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c68844d11ecbb80272bb3d7e0d" ON "exercise_progress"  ("exercise_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_c740dbf3b756a17c3be9871d2c" ON "exercise_progress"  ("learner_reference", "exercise_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD CONSTRAINT "FK_3c27a344578024c6bb93ee7453c" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" ADD CONSTRAINT "FK_dffb399352c142aee29ac980dd6" FOREIGN KEY ("execution_profile_id") REFERENCES "execution_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_results" ADD CONSTRAINT "FK_2fff8fc510c932517aa4c352169" FOREIGN KEY ("execution_job_id") REFERENCES "execution_jobs"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" ADD CONSTRAINT "FK_4904335441db4e86b2827396f2d" FOREIGN KEY ("learning_path_id") REFERENCES "learning_paths"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "modules" ADD CONSTRAINT "FK_0a00005552998b16b7e89340843" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" ADD CONSTRAINT "FK_35fb2307535d90a6ed290af1f4a" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "FK_981fe5630d2fbd192cb752e66d8" FOREIGN KEY ("module_id") REFERENCES "modules"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "FK_26718d98059c38459d2c64ec824" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "FK_617340d1b9a1071bcef4ec18b86" FOREIGN KEY ("execution_profile_id") REFERENCES "execution_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" ADD CONSTRAINT "FK_f00e48a848687046ff94b35b8eb" FOREIGN KEY ("assessment_profile_id") REFERENCES "assessment_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" ADD CONSTRAINT "FK_f1a0a1e825041c238c104861123" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" ADD CONSTRAINT "FK_f25cc2ef74e4af1f62f2b2b3690" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" ADD CONSTRAINT "FK_b6d6949d036e7ce0c6717ba9416" FOREIGN KEY ("assessment_profile_id") REFERENCES "assessment_profiles"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "FK_34a857e07eeb0899333a0fa33e9" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" ADD CONSTRAINT "FK_afdc631a8b3f90ec1c717308baa" FOREIGN KEY ("assessment_profile_id") REFERENCES "assessment_profiles"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD CONSTRAINT "FK_5df2760666f939a5e7bff79a5c5" FOREIGN KEY ("assessment_result_id") REFERENCES "assessment_results"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" ADD CONSTRAINT "FK_a8c725fb1d724d872e2405eb885" FOREIGN KEY ("test_case_id") REFERENCES "test_cases"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD CONSTRAINT "FK_a7099421b8513fbd060545251e1" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" ADD CONSTRAINT "FK_8606c0e78911eb28e7fb32bd0dd" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" ADD CONSTRAINT "FK_070b6a54501fe8b00564f612c0e" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "FK_cdedd241911ab85d4810cdf6120" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "FK_98399f287a79d0cf03555cd0542" FOREIGN KEY ("contest_exercise_id") REFERENCES "contest_exercises"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "FK_887c9a7497dc3c9926ed7989af3" FOREIGN KEY ("contest_participant_id") REFERENCES "contest_participants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" ADD CONSTRAINT "FK_6158d5e0abc105487bfe5a4ff9f" FOREIGN KEY ("submission_id") REFERENCES "submissions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "FK_56bce513837b5064448dc1a7bd9" FOREIGN KEY ("contest_participant_id") REFERENCES "contest_participants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "FK_08a46cdffe44f936d6acc556850" FOREIGN KEY ("contest_exercise_id") REFERENCES "contest_exercises"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" ADD CONSTRAINT "FK_8d2b8ce4f8ee7f136f17b4e36d7" FOREIGN KEY ("best_submission_id") REFERENCES "submissions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" ADD CONSTRAINT "FK_505de6f48d4322f725756023f5c" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" ADD CONSTRAINT "FK_633b072c38f6dcbcb1815ab6961" FOREIGN KEY ("contest_participant_id") REFERENCES "contest_participants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" ADD CONSTRAINT "FK_616d7e0130cff8b5196ca881339" FOREIGN KEY ("contest_id") REFERENCES "contests"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" ADD CONSTRAINT "FK_fd63309ff655e32a9a709e3a4f9" FOREIGN KEY ("learning_path_id") REFERENCES "learning_paths"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_progress" ADD CONSTRAINT "FK_980e74721039ebe210fee2eeca2" FOREIGN KEY ("lesson_id") REFERENCES "lessons"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_progress" ADD CONSTRAINT "FK_c68844d11ecbb80272bb3d7e0d3" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_progress" ADD CONSTRAINT "FK_ce826a5f22c832dd9c0d1eaa0b2" FOREIGN KEY ("best_submission_id") REFERENCES "submissions"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "exercise_progress" DROP CONSTRAINT "FK_ce826a5f22c832dd9c0d1eaa0b2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_progress" DROP CONSTRAINT "FK_c68844d11ecbb80272bb3d7e0d3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lesson_progress" DROP CONSTRAINT "FK_980e74721039ebe210fee2eeca2"`,
    );
    await queryRunner.query(
      `ALTER TABLE "enrollments" DROP CONSTRAINT "FK_fd63309ff655e32a9a709e3a4f9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_events" DROP CONSTRAINT "FK_616d7e0130cff8b5196ca881339"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" DROP CONSTRAINT "FK_633b072c38f6dcbcb1815ab6961"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_results" DROP CONSTRAINT "FK_505de6f48d4322f725756023f5c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "FK_8d2b8ce4f8ee7f136f17b4e36d7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "FK_08a46cdffe44f936d6acc556850"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercise_scores" DROP CONSTRAINT "FK_56bce513837b5064448dc1a7bd9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "FK_6158d5e0abc105487bfe5a4ff9f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "FK_887c9a7497dc3c9926ed7989af3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "FK_98399f287a79d0cf03555cd0542"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_submissions" DROP CONSTRAINT "FK_cdedd241911ab85d4810cdf6120"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_participants" DROP CONSTRAINT "FK_070b6a54501fe8b00564f612c0e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP CONSTRAINT "FK_8606c0e78911eb28e7fb32bd0dd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "contest_exercises" DROP CONSTRAINT "FK_a7099421b8513fbd060545251e1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP CONSTRAINT "FK_a8c725fb1d724d872e2405eb885"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_case_results" DROP CONSTRAINT "FK_5df2760666f939a5e7bff79a5c5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "FK_afdc631a8b3f90ec1c717308baa"`,
    );
    await queryRunner.query(
      `ALTER TABLE "assessment_results" DROP CONSTRAINT "FK_34a857e07eeb0899333a0fa33e9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "test_cases" DROP CONSTRAINT "FK_b6d6949d036e7ce0c6717ba9416"`,
    );
    await queryRunner.query(
      `ALTER TABLE "submissions" DROP CONSTRAINT "FK_f25cc2ef74e4af1f62f2b2b3690"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercise_files" DROP CONSTRAINT "FK_f1a0a1e825041c238c104861123"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "FK_f00e48a848687046ff94b35b8eb"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "FK_617340d1b9a1071bcef4ec18b86"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "FK_26718d98059c38459d2c64ec824"`,
    );
    await queryRunner.query(
      `ALTER TABLE "exercises" DROP CONSTRAINT "FK_981fe5630d2fbd192cb752e66d8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lessons" DROP CONSTRAINT "FK_35fb2307535d90a6ed290af1f4a"`,
    );
    await queryRunner.query(
      `ALTER TABLE "modules" DROP CONSTRAINT "FK_0a00005552998b16b7e89340843"`,
    );
    await queryRunner.query(
      `ALTER TABLE "courses" DROP CONSTRAINT "FK_4904335441db4e86b2827396f2d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_results" DROP CONSTRAINT "FK_2fff8fc510c932517aa4c352169"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP CONSTRAINT "FK_dffb399352c142aee29ac980dd6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "execution_jobs" DROP CONSTRAINT "FK_3c27a344578024c6bb93ee7453c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c740dbf3b756a17c3be9871d2c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c68844d11ecbb80272bb3d7e0d"`,
    );
    await queryRunner.query(`DROP TABLE "exercise_progress"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_229b053ab9885b1572a23eb6c3"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_980e74721039ebe210fee2eeca"`,
    );
    await queryRunner.query(`DROP TABLE "lesson_progress"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0bc0010dd91ba438173cf348a0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fd63309ff655e32a9a709e3a4f"`,
    );
    await queryRunner.query(`DROP TABLE "enrollments"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_56c9165604e5bde38b09ee6c95"`,
    );
    await queryRunner.query(`DROP TABLE "contest_events"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_335d4f85964e42a68757da476d"`,
    );
    await queryRunner.query(`DROP TABLE "contest_results"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_62dfb702580735b19d88b0d149"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_08a46cdffe44f936d6acc55685"`,
    );
    await queryRunner.query(`DROP TABLE "contest_exercise_scores"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f360322a53c0177215cd9c3fa9"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_cdedd241911ab85d4810cdf612"`,
    );
    await queryRunner.query(`DROP TABLE "contest_submissions"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_55ddd4dfca3e222d04900e5530"`,
    );
    await queryRunner.query(`DROP TABLE "contest_participants"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_406f087ced52ccc0335c3b9a73"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8606c0e78911eb28e7fb32bd0d"`,
    );
    await queryRunner.query(`DROP TABLE "contest_exercises"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_599c2d45b92f3aca0cbb687a86"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_31732682d59a0a592b1cbcc987"`,
    );
    await queryRunner.query(`DROP TABLE "contests"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_a8c725fb1d724d872e2405eb88"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5df2760666f939a5e7bff79a5c"`,
    );
    await queryRunner.query(`DROP TABLE "test_case_results"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_afdc631a8b3f90ec1c717308ba"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_34a857e07eeb0899333a0fa33e"`,
    );
    await queryRunner.query(`DROP TABLE "assessment_results"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6e70c2f764c42fc97eb05d83f5"`,
    );
    await queryRunner.query(`DROP TABLE "test_cases"`);
    await queryRunner.query(`DROP TABLE "assessment_profiles"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d362216e54c26ffa3e564ff00c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d4842916487f15fcca89b1a918"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f25cc2ef74e4af1f62f2b2b369"`,
    );
    await queryRunner.query(`DROP TABLE "submissions"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ebafdea478bcf0f87a6ae35def"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_bda5b4f177c50ae4a954557087"`,
    );
    await queryRunner.query(`DROP TABLE "exercise_files"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6266a4e55c94c853d2a453fa7e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f00e48a848687046ff94b35b8e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_617340d1b9a1071bcef4ec18b8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_26718d98059c38459d2c64ec82"`,
    );
    await queryRunner.query(`DROP TABLE "exercises"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3615a9216830f639fb4d812b36"`,
    );
    await queryRunner.query(`DROP TABLE "lessons"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2917f6d45df2765215455afa69"`,
    );
    await queryRunner.query(`DROP TABLE "modules"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_61dc875e7ef5c73d3eca0feeef"`,
    );
    await queryRunner.query(`DROP TABLE "courses"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d88483ebf3c23e6dc86f17f457"`,
    );
    await queryRunner.query(`DROP TABLE "learning_paths"`);
    await queryRunner.query(`DROP TABLE "execution_results"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b68b29555282958294eac77671"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_dffb399352c142aee29ac980dd"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_3c27a344578024c6bb93ee7453"`,
    );
    await queryRunner.query(`DROP TABLE "execution_jobs"`);
    await queryRunner.query(`DROP TABLE "execution_profiles"`);
  }
}
