import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ContestStatus,
  ContestVisibility,
  Permission,
  Role,
} from '@/common/constants.common';
import { ContestSubmissionEntity } from '@/database/models/contests.models';
import { ContestParticipationService } from '@/modules/contests/contest-participation.service';
import { ContestsService } from '@/modules/contests/contests.service';
import { CreateContestDto } from '@/modules/contests/dto/create-contest.dto';
import { GetContestsDto } from '@/modules/contests/dto/get-contests.dto';
import { GetExercisesDto } from '@/modules/exercises/dto/get-exercises.dto';
import { ExercisesService } from '@/modules/exercises/exercises.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import type { AuthUser } from '@/types/auth';
import {
  expectViolation,
  insert as insertRow,
  latestDataSource,
} from './support/database';
import { asLearner } from './support/learners';
import { seedModule } from './support/seed';
import {
  contestLeaderboardService,
  contestParticipationService,
  contestsService,
  exercisesService,
  submissionsService,
} from './support/services';

const source = [{ path: 'main.py', content: 'print(input())' }];
const MINUTE = 60_000;

function user(id: string, permissions: string[] = []): AuthUser {
  return {
    id,
    name: id,
    email: `${id}@example.com`,
    role: Role.USER,
    avatarSeed: id,
    avatarUrl: null,
    permissions,
  };
}

const learner = user('viewer');
const academy = user('author', [Permission.ACADEMY]);

describe('contests', () => {
  let db: DataSource;
  let contests: ContestsService;
  let participation: ContestParticipationService;
  let exercises: ExercisesService;
  let submissions: SubmissionsService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const createContest = (columns: Record<string, unknown> = {}) => {
    const values = {
      title: 'Contest',
      start_at: new Date(Date.now() - 60 * MINUTE),
      end_at: new Date(Date.now() + 120 * MINUTE),
      status: 'active',
      ...columns,
    };
    const names = Object.keys(values);

    return insert(
      `INSERT INTO contests (${names.join(', ')})
       VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(values),
    );
  };

  const addExercise = (contestId: string, exerciseId = ids.contestOnly) =>
    insert(
      `INSERT INTO contest_exercises (contest_id, exercise_id) VALUES ($1, $2)`,
      [contestId, exerciseId],
    );

  const submit = (learnerId: string, contestId: string, exerciseId: string) =>
    participation.submit(asLearner(learnerId), contestId, {
      contestExerciseId: exerciseId,
      sourceSnapshot: source,
    });

  beforeAll(async () => {
    db = await latestDataSource();
    contests = contestsService(db);
    participation = contestParticipationService(db);
    exercises = exercisesService(db);
    submissions = submissionsService(db);

    const moduleId = await seedModule(db);
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
    );
    const assessmentProfileId = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output)
       VALUES ($1, 'Echo', 'output', 'hi', 'hi')`,
      [assessmentProfileId],
    );
    const exercise = (title: string, status: string, visibility: string) =>
      insert(
        `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id, assessment_overrides)
         VALUES ($1, $2, 'beginner', $3, $4, $5, '{"gradingStrategy": "binary"}')`,
        [moduleId, title, status, visibility, assessmentProfileId],
      );

    ids.public = await exercise('Public', 'published', 'public');
    ids.contestOnly = await exercise(
      'Contest only',
      'published',
      'contest_only',
    );
    ids.draft = await exercise('Draft', 'draft', 'public');

    for (const exerciseId of [ids.public, ids.contestOnly]) {
      await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
        [exerciseId, python],
      );
    }
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('constraints', () => {
    it('rejects a per-participant duration longer than the contest window', async () => {
      await expectViolation(
        createContest({
          start_at: new Date('2026-01-01T09:00:00Z'),
          end_at: new Date('2026-01-01T10:00:00Z'),
          duration_minutes: 61,
        }),
        '23514',
      );
    });

    it('rejects a private contest without an invite code', async () => {
      await expectViolation(createContest({ visibility: 'private' }), '23514');
    });

    it('rejects a participant deadline before the clock starts', async () => {
      const contestId = await createContest();

      await expectViolation(
        insert(
          `INSERT INTO contest_participants (contest_id, learner_reference, started_at, deadline_at)
           VALUES ($1, 'x', now(), now() - interval '1 minute')`,
          [contestId],
        ),
        '23514',
      );
    });

    it('keeps late submissions out of scoring', async () => {
      const contestId = await createContest();
      const contestExerciseId = await addExercise(contestId);
      const participantId = await insert(
        `INSERT INTO contest_participants (contest_id, learner_reference, started_at, deadline_at)
         VALUES ($1, 'late', now(), now())`,
        [contestId],
      );
      const submissionId = await insert(
        `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number)
         VALUES ($1, 'late', '[]', 1)`,
        [ids.contestOnly],
      );

      await expectViolation(
        insert(
          `INSERT INTO contest_submissions (contest_id, contest_exercise_id, contest_participant_id, submission_id, attempt_number, is_late, status)
           VALUES ($1, $2, $3, $4, 1, true, 'scored')`,
          [contestId, contestExerciseId, participantId, submissionId],
        ),
        '23514',
      );
    });

    it('requires an achievement time once a best submission is recorded', async () => {
      const contestId = await createContest();
      const contestExerciseId = await addExercise(contestId);
      const participantId = await insert(
        `INSERT INTO contest_participants (contest_id, learner_reference, started_at, deadline_at)
         VALUES ($1, 'best', now(), now())`,
        [contestId],
      );
      const submissionId = await insert(
        `INSERT INTO submissions (exercise_id, learner_reference, source_snapshot, attempt_number)
         VALUES ($1, 'best', '[]', 1)`,
        [ids.contestOnly],
      );

      await expectViolation(
        insert(
          `INSERT INTO contest_exercise_scores (contest_participant_id, contest_exercise_id, best_submission_id, score)
           VALUES ($1, $2, $3, 10)`,
          [participantId, contestExerciseId, submissionId],
        ),
        '23514',
      );
    });
  });

  describe('submitting', () => {
    const clock = async (participantId: string) => {
      const [row] = await db.query<
        { started_at: Date; deadline_at: Date; start_at: Date; end_at: Date }[]
      >(
        `SELECT p.started_at, p.deadline_at, c.start_at, c.end_at
         FROM contest_participants p JOIN contests c ON c.id = p.contest_id
         WHERE p.id = $1`,
        [participantId],
      );
      return row;
    };

    it('starts the clock at the contest start for early registrations', async () => {
      const contestId = await createContest({
        status: 'published',
        start_at: new Date(Date.now() + 60 * MINUTE),
        end_at: new Date(Date.now() + 180 * MINUTE),
        duration_minutes: 30,
      });
      const participant = await participation.register(
        asLearner('early'),
        contestId,
      );
      const row = await clock(participant.id);

      expect(row.started_at).toEqual(row.start_at);
      expect(row.deadline_at.getTime() - row.start_at.getTime()).toBe(
        30 * MINUTE,
      );
    });

    it('starts the clock at registration for late registrations', async () => {
      const contestId = await createContest({ duration_minutes: 30 });
      const contestExerciseId = await addExercise(contestId);

      const before = Date.now();
      const participant = await participation.register(
        asLearner('starter'),
        contestId,
      );
      const row = await clock(participant.id);
      const first = await submit('starter', contestId, contestExerciseId);

      expect(row.started_at.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(row.started_at.getTime()).toBeLessThanOrEqual(Date.now());
      expect(row.deadline_at.getTime() - row.started_at.getTime()).toBe(
        30 * MINUTE,
      );
      expect(first).toMatchObject({
        attemptNumber: 1,
        isLate: false,
        status: 'pending',
      });
    });

    it('caps the personal deadline at the contest end', async () => {
      const contestId = await createContest({
        end_at: new Date(Date.now() + 10 * MINUTE),
        duration_minutes: 60,
      });
      const participant = await participation.register(
        asLearner('capped'),
        contestId,
      );
      const row = await clock(participant.id);

      expect(row.deadline_at).toEqual(row.end_at);
    });

    it('keeps the clock when a participant leaves and registers again', async () => {
      const contestId = await createContest({ duration_minutes: 30 });
      const first = await participation.register(
        asLearner('returning'),
        contestId,
      );

      await participation.withdraw('returning', contestId);
      const again = await participation.register(
        asLearner('returning'),
        contestId,
      );

      expect(again.startedAt).toEqual(first.startedAt);
      expect(again.deadlineAt).toEqual(first.deadlineAt);
    });

    it('refuses submissions once the contest has ended, even before the scheduler runs', async () => {
      const contestId = await createContest({
        start_at: new Date(Date.now() - 120 * MINUTE),
        end_at: new Date(Date.now() + MINUTE),
      });
      const contestExerciseId = await addExercise(contestId);
      await participation.register(asLearner('closing'), contestId);
      await db.query(
        `UPDATE contests SET end_at = now() - interval '1 second' WHERE id = $1`,
        [contestId],
      );

      await expect(
        submit('closing', contestId, contestExerciseId),
      ).rejects.toThrow('This contest is not accepting submissions');
    });

    it('accepts submissions from the start, even before the scheduler runs', async () => {
      const contestId = await createContest({ status: 'published' });
      const contestExerciseId = await addExercise(contestId);
      await participation.register(asLearner('early'), contestId);

      await expect(
        submit('early', contestId, contestExerciseId),
      ).resolves.toMatchObject({ attemptNumber: 1 });
    });

    it('numbers concurrent attempts without gaps or duplicates', async () => {
      const contestId = await createContest();
      const contestExerciseId = await addExercise(contestId);
      await participation.register(asLearner('racer'), contestId);

      const created = await Promise.all(
        Array.from({ length: 4 }, () =>
          submit('racer', contestId, contestExerciseId),
        ),
      );

      expect(created.map((row) => row.attemptNumber).sort()).toEqual([
        1, 2, 3, 4,
      ]);
    });

    it('enforces the submission limit per exercise', async () => {
      const contestId = await createContest({ submission_limit: 1 });
      const contestExerciseId = await addExercise(contestId);
      await participation.register(asLearner('limited'), contestId);

      await submit('limited', contestId, contestExerciseId);

      await expect(
        submit('limited', contestId, contestExerciseId),
      ).rejects.toThrow(BadRequestException);
    });

    it('accepts submissions after the personal deadline without scoring them', async () => {
      const contestId = await createContest({ duration_minutes: 30 });
      const contestExerciseId = await addExercise(contestId);
      const participant = await participation.register(
        asLearner('slow'),
        contestId,
      );
      await db.query(
        `UPDATE contest_participants
         SET started_at = now() - interval '40 minutes', deadline_at = now() - interval '10 minutes'
         WHERE id = $1`,
        [participant.id],
      );

      const late = await submit('slow', contestId, contestExerciseId);

      expect(late).toMatchObject({ isLate: true, status: 'unscored' });
    });

    it('rejects late submissions when the contest policy says so', async () => {
      const contestId = await createContest({
        duration_minutes: 30,
        late_submission_policy: 'reject',
      });
      const contestExerciseId = await addExercise(contestId);
      const participant = await participation.register(
        asLearner('strict'),
        contestId,
      );
      await db.query(
        `UPDATE contest_participants
         SET started_at = now() - interval '40 minutes', deadline_at = now() - interval '10 minutes'
         WHERE id = $1`,
        [participant.id],
      );

      await expect(
        submit('strict', contestId, contestExerciseId),
      ).rejects.toThrow('Your contest time is over');
      expect(
        await db
          .getRepository(ContestSubmissionEntity)
          .countBy({ contestParticipantId: participant.id }),
      ).toBe(0);
    });

    it('returns the original contest submission for a repeated key, even after the contest ends', async () => {
      const contestId = await createContest({ submission_limit: 1 });
      const contestExerciseId = await addExercise(contestId);
      await participation.register(asLearner('retrying'), contestId);
      const request = { contestExerciseId, sourceSnapshot: source };

      const first = await participation.submit(
        asLearner('retrying'),
        contestId,
        request,
        'contest-key',
      );
      await db.query(`UPDATE contests SET status = 'ended' WHERE id = $1`, [
        contestId,
      ]);
      const again = await participation.submit(
        asLearner('retrying'),
        contestId,
        request,
        'contest-key',
      );

      expect(again.id).toBe(first.id);
      expect(again.submissionId).toBe(first.submissionId);
    });

    it('refuses a key reused for another contest exercise', async () => {
      const contestId = await createContest();
      const first = await addExercise(contestId);
      const second = await addExercise(contestId, ids.public);
      await participation.register(asLearner('mixing'), contestId);
      await participation.submit(
        asLearner('mixing'),
        contestId,
        { contestExerciseId: first, sourceSnapshot: source },
        'mixed-key',
      );

      await expect(
        participation.submit(
          asLearner('mixing'),
          contestId,
          { contestExerciseId: second, sourceSnapshot: source },
          'mixed-key',
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('keeps contest-only exercises out of practice', async () => {
      await expect(
        submissions.create('practice', {
          exerciseId: ids.contestOnly,
          sourceSnapshot: source,
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('visibility', () => {
    const exerciseQuery = (filters: Partial<GetExercisesDto> = {}) =>
      Object.assign(new GetExercisesDto(), filters);

    it('lists only published public exercises to learners', async () => {
      const { items } = await exercises.findAll(exerciseQuery(), learner);

      expect(items.map((exercise) => exercise.id)).toEqual([ids.public]);
    });

    it('lists every exercise to academy users', async () => {
      const { items } = await exercises.findAll(exerciseQuery(), academy);

      expect(items.map((exercise) => exercise.id).sort()).toEqual(
        [ids.public, ids.contestOnly, ids.draft].sort(),
      );
    });

    it('hides contest-only and draft exercises from learners', async () => {
      await expect(exercises.findOne(ids.contestOnly, learner)).rejects.toThrow(
        NotFoundException,
      );
      await expect(exercises.findOne(ids.draft, learner)).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        exercises.findOne(ids.contestOnly, academy),
      ).resolves.toMatchObject({ id: ids.contestOnly });
    });

    it('hides draft contests from learners', async () => {
      const draftId = await createContest({ status: 'draft', title: 'Hidden' });

      const { items } = await contests.findAll(new GetContestsDto(), learner);
      const all = await contests.findAll(
        Object.assign(new GetContestsDto(), { limit: 100 }),
        academy,
      );

      expect(items.map((contest) => contest.id)).not.toContain(draftId);
      expect(all.items.map((contest) => contest.id)).toContain(draftId);
      await expect(contests.findOne(draftId, learner)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('reveals contest exercises to learners only once the contest is running', async () => {
      const scheduledId = await createContest({
        status: 'scheduled',
        start_at: new Date(Date.now() + 60 * MINUTE),
        end_at: new Date(Date.now() + 180 * MINUTE),
      });
      await addExercise(scheduledId);
      const activeId = await createContest();
      await addExercise(activeId);

      const scheduled = await contests.findOne(scheduledId, learner);
      const active = await contests.findOne(activeId, learner);
      const [contestExercise] = active.exercises;

      expect(scheduled.exercises).toBeUndefined();
      expect(contestExercise.exercise).toMatchObject({
        id: ids.contestOnly,
        title: 'Contest only',
      });
      expect(
        JSON.parse(JSON.stringify(contestExercise.exercise)) as object,
      ).not.toHaveProperty('assessmentOverrides');
    });
  });

  describe('private contests', () => {
    let contestId: string;
    let inviteCode: string;

    const response = (value: unknown) =>
      JSON.parse(JSON.stringify(value)) as object;

    beforeAll(async () => {
      const contest = await contests.create(
        Object.assign(new CreateContestDto(), {
          title: 'Invite only',
          startAt: new Date(Date.now() - 60 * MINUTE),
          endAt: new Date(Date.now() + 120 * MINUTE),
          visibility: ContestVisibility.PRIVATE,
        }),
      );
      contestId = contest.id;
      await db.query(`UPDATE contests SET status = $2 WHERE id = $1`, [
        contestId,
        ContestStatus.ACTIVE,
      ]);
      inviteCode = contest.inviteCode!;
    });

    it('generates an invite code that only academy users can read', async () => {
      expect(inviteCode).toMatch(/^[\w-]{24}$/);
      await expect(contests.findOne(contestId, academy)).resolves.toMatchObject(
        { inviteCode },
      );
      expect(
        response(await contests.findByInviteCode(inviteCode)),
      ).not.toHaveProperty('inviteCode');
    });

    it('hides the contest from learners who were not invited', async () => {
      const outsider = user('outsider');
      const { items } = await contests.findAll(
        Object.assign(new GetContestsDto(), { limit: 100 }),
        outsider,
      );

      expect(items.map((contest) => contest.id)).not.toContain(contestId);
      await expect(contests.findOne(contestId, outsider)).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        contestLeaderboardService(db).view(contestId, outsider, {
          page: 1,
          limit: 20,
        }),
      ).rejects.toThrow(NotFoundException);
      await expect(
        participation.register(asLearner('outsider'), contestId),
      ).rejects.toThrow(NotFoundException);
      await expect(
        participation.register(asLearner('outsider'), contestId, 'wrong-code'),
      ).rejects.toThrow(NotFoundException);
    });

    it('lets learners with the invite code find and join the contest', async () => {
      const invited = user('invited');

      await expect(
        contests.findByInviteCode(inviteCode),
      ).resolves.toMatchObject({
        id: contestId,
      });
      await participation.register(asLearner('invited'), contestId, inviteCode);

      const { items } = await contests.findAll(
        Object.assign(new GetContestsDto(), { limit: 100 }),
        invited,
      );
      expect(items.map((contest) => contest.id)).toContain(contestId);
      expect(
        response(await contests.findOne(contestId, invited)),
      ).not.toHaveProperty('inviteCode');
    });

    it('retires the old code when a new one is issued', async () => {
      const { inviteCode: rotated } =
        await contests.rotateInviteCode(contestId);

      expect(rotated).not.toBe(inviteCode);
      await expect(contests.findByInviteCode(inviteCode)).rejects.toThrow(
        NotFoundException,
      );
      await expect(
        participation.register(asLearner('late-invite'), contestId, inviteCode),
      ).rejects.toThrow(NotFoundException);
      await expect(
        participation.register(asLearner('late-invite'), contestId, rotated),
      ).resolves.toMatchObject({ learnerReference: 'late-invite' });
    });

    it('refuses invite codes for public contests', async () => {
      const publicId = await createContest();

      await expect(contests.rotateInviteCode(publicId)).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
