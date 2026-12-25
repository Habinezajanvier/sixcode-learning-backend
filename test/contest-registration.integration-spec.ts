import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ContestEventType,
  ContestParticipantStatus,
} from '@/common/constants.common';
import {
  ContestEventEntity,
  ContestParticipantEntity,
} from '@/database/models/contests.models';
import { ContestParticipationService } from '@/modules/contests/contest-participation.service';
import { ContestsService } from '@/modules/contests/contests.service';
import { CreateContestDto } from '@/modules/contests/dto/create-contest.dto';
import { insert as insertRow, latestDataSource } from './support/database';
import { asLearner } from './support/learners';
import { seedModule } from './support/seed';
import {
  contestParticipationService,
  contestsService,
} from './support/services';

const MINUTE = 60_000;
const minutes = (count: number) => new Date(Date.now() + count * MINUTE);
const source = [{ path: 'main.py', content: 'print(input())' }];

describe('contest registration', () => {
  let db: DataSource;
  let contests: ContestsService;
  let participation: ContestParticipationService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const contest = async (columns: Record<string, unknown> = {}) => {
    const values = {
      title: 'Contest',
      start_at: minutes(-60),
      end_at: minutes(120),
      status: 'active',
      ...columns,
    };
    const names = Object.keys(values);
    const contestId = await insert(
      `INSERT INTO contests (${names.join(', ')})
       VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(values),
    );
    const contestExerciseId = await insert(
      `INSERT INTO contest_exercises (contest_id, exercise_id) VALUES ($1, $2)`,
      [contestId, ids.exercise],
    );
    return { contestId, contestExerciseId };
  };

  const enroll = (learner: string, status = 'active') =>
    insert(
      `INSERT INTO enrollments (learner_reference, learning_path_id, status) VALUES ($1, $2, $3)`,
      [learner, ids.path, status],
    );

  const events = (contestId: string) =>
    db.getRepository(ContestEventEntity).find({
      where: { contestId },
      order: { createdAt: 'ASC' },
    });

  beforeAll(async () => {
    db = await latestDataSource();
    contests = contestsService(db);
    participation = contestParticipationService(db);

    const moduleId = await seedModule(db);
    [{ id: ids.path }] = await db.query<{ id: string }[]>(
      `SELECT id FROM learning_paths LIMIT 1`,
    );
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
    );
    const profile = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output)
       VALUES ($1, 'Echo', 'output', 'hi', 'hi')`,
      [profile],
    );
    ids.exercise = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id)
       VALUES ($1, 'Echo', 'beginner', 'published', 'contest_only', $2)`,
      [moduleId, profile],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.exercise, python],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('eligibility', () => {
    it('lets anyone register when the contest names no learning path', async () => {
      const { contestId } = await contest();

      await expect(
        participation.register(asLearner('anyone'), contestId),
      ).resolves.toMatchObject({ status: ContestParticipantStatus.REGISTERED });
    });

    it('only lets learners enrolled in or done with its learning path register', async () => {
      const { contestId } = await contest({ learning_path_id: ids.path });
      await enroll('enrolled');
      await enroll('graduate', 'completed');
      await enroll('dropped', 'dropped');
      const refused = new ForbiddenException(
        'This contest is only open to learners enrolled in its learning path',
      );

      await expect(
        participation.register(asLearner('enrolled'), contestId),
      ).resolves.toMatchObject({ learnerReference: 'enrolled' });
      await expect(
        participation.register(asLearner('graduate'), contestId),
      ).resolves.toMatchObject({ learnerReference: 'graduate' });
      await expect(
        participation.register(asLearner('stranger'), contestId),
      ).rejects.toThrow(refused);
      await expect(
        participation.register(asLearner('dropped'), contestId),
      ).rejects.toThrow(refused);
    });

    it('refuses a learning path that does not exist', async () => {
      await expect(
        contests.create(
          Object.assign(new CreateContestDto(), {
            title: 'Cohort',
            startAt: minutes(60),
            endAt: minutes(120),
            learningPathId: '00000000-0000-4000-8000-000000000000',
          }),
        ),
      ).rejects.toThrow(new BadRequestException('Learning path not found'));
    });

    it('accepts an existing learning path on a draft', async () => {
      const created = await contests.create(
        Object.assign(new CreateContestDto(), {
          title: 'Cohort',
          startAt: minutes(60),
          endAt: minutes(120),
          learningPathId: ids.path,
        }),
      );

      expect(created.learningPathId).toBe(ids.path);
      await expect(
        contests.update(created.id, { learningPathId: null }),
      ).resolves.toMatchObject({ learningPathId: null });
    });
  });

  describe('withdrawing', () => {
    it('lets a learner withdraw before submitting', async () => {
      const { contestId } = await contest();
      await participation.register(asLearner('hesitant'), contestId);

      await participation.withdraw('hesitant', contestId);

      await expect(
        participation.registration('hesitant', contestId),
      ).resolves.toMatchObject({ status: ContestParticipantStatus.WITHDRAWN });
    });

    it('keeps a learner in the contest once they have submitted', async () => {
      const { contestId, contestExerciseId } = await contest();
      await participation.register(asLearner('committed'), contestId);
      await participation.submit(asLearner('committed'), contestId, {
        contestExerciseId,
        sourceSnapshot: source,
      });

      await expect(
        participation.withdraw('committed', contestId),
      ).rejects.toThrow(
        new ConflictException(
          'You cannot withdraw after submitting to this contest',
        ),
      );
    });
  });

  describe('display profile', () => {
    const profileOf = (learnerReference: string, contestId: string) =>
      db.getRepository(ContestParticipantEntity).findOneOrFail({
        where: { learnerReference, contestId },
        select: { displayName: true, avatarSeed: true, avatarUrl: true },
      });

    it('keeps the name and avatar the platform knows the learner by', async () => {
      const { contestId } = await contest();

      await participation.register(
        { ...asLearner('pictured', 'Ada'), avatarUrl: 'https://img/ada.png' },
        contestId,
      );

      await expect(profileOf('pictured', contestId)).resolves.toEqual({
        displayName: 'Ada',
        avatarSeed: 'pictured',
        avatarUrl: 'https://img/ada.png',
      });
    });

    it('refreshes it when the learner registers again or submits', async () => {
      const { contestId, contestExerciseId } = await contest();
      await participation.register(asLearner('renamed', 'Old'), contestId);

      await participation.register(asLearner('renamed', 'Newer'), contestId);
      await expect(profileOf('renamed', contestId)).resolves.toMatchObject({
        displayName: 'Newer',
      });

      await participation.submit(asLearner('renamed', 'Newest'), contestId, {
        contestExerciseId,
        sourceSnapshot: source,
      });
      await expect(profileOf('renamed', contestId)).resolves.toMatchObject({
        displayName: 'Newest',
      });
    });
  });

  describe('registration status', () => {
    it("shows learners their own registration and the server's time", async () => {
      const startAt = minutes(-30);
      const { contestId } = await contest({
        start_at: startAt,
        duration_minutes: 45,
      });
      const before = Date.now();
      await participation.register(asLearner('timed'), contestId);

      const registration = await participation.registration('timed', contestId);

      expect(registration).toMatchObject({
        status: ContestParticipantStatus.REGISTERED,
        disqualificationReason: null,
      });
      expect(registration.startedAt.getTime()).toBeGreaterThanOrEqual(
        before - 1000,
      );
      expect(
        registration.deadlineAt.getTime() - registration.startedAt.getTime(),
      ).toBe(45 * MINUTE);
      expect(registration.serverTime).toBeInstanceOf(Date);
    });

    it('reports learners who are not registered', async () => {
      const { contestId } = await contest();

      await expect(
        participation.registration('nobody', contestId),
      ).rejects.toThrow(
        new NotFoundException('You are not registered for this contest'),
      );
    });
  });

  describe('disqualification', () => {
    it('stops a disqualified participant from submitting or registering again', async () => {
      const { contestId, contestExerciseId } = await contest();
      const participant = await participation.register(
        asLearner('cheater'),
        contestId,
      );

      const disqualified = await contests.disqualify(
        contestId,
        participant.id,
        'organiser',
        { reason: 'Shared answers' },
      );

      expect(disqualified).toMatchObject({
        status: ContestParticipantStatus.DISQUALIFIED,
        disqualificationReason: 'Shared answers',
      });
      expect(disqualified.disqualifiedAt).toBeInstanceOf(Date);
      await expect(
        participation.submit(asLearner('cheater'), contestId, {
          contestExerciseId,
          sourceSnapshot: source,
        }),
      ).rejects.toThrow(
        new ForbiddenException('You are not registered for this contest'),
      );
      await expect(
        participation.register(asLearner('cheater'), contestId),
      ).rejects.toThrow(
        new ForbiddenException('You were disqualified from this contest'),
      );
      await expect(
        participation.registration('cheater', contestId),
      ).resolves.toMatchObject({ disqualificationReason: 'Shared answers' });
      expect((await events(contestId)).at(-1)).toMatchObject({
        eventType: ContestEventType.PARTICIPANT_DISQUALIFIED,
        eventData: {
          participantId: participant.id,
          disqualifiedBy: 'organiser',
          reason: 'Shared answers',
        },
      });
    });

    it('reinstates a participant where they left off', async () => {
      const { contestId, contestExerciseId } = await contest();
      const submitted = await participation.register(
        asLearner('submitted'),
        contestId,
      );
      await participation.submit(asLearner('submitted'), contestId, {
        contestExerciseId,
        sourceSnapshot: source,
      });
      const idle = await participation.register(asLearner('idle'), contestId);

      for (const { id } of [submitted, idle]) {
        await contests.disqualify(contestId, id, 'organiser', {
          reason: 'Mistake',
        });
      }

      await expect(
        contests.reinstate(contestId, submitted.id, 'organiser'),
      ).resolves.toMatchObject({
        status: ContestParticipantStatus.ACTIVE,
        disqualifiedAt: null,
        disqualificationReason: null,
      });
      await expect(
        contests.reinstate(contestId, idle.id, 'organiser'),
      ).resolves.toMatchObject({ status: ContestParticipantStatus.REGISTERED });
      await expect(
        participation.submit(asLearner('submitted'), contestId, {
          contestExerciseId,
          sourceSnapshot: source,
        }),
      ).resolves.toMatchObject({ attemptNumber: 2 });
      expect(
        (await events(contestId))
          .filter(
            ({ eventType }) =>
              eventType === ContestEventType.PARTICIPANT_REINSTATED,
          )
          .map(({ eventData }) => eventData),
      ).toEqual([
        { participantId: submitted.id, reinstatedBy: 'organiser' },
        { participantId: idle.id, reinstatedBy: 'organiser' },
      ]);
    });

    it('only disqualifies competitors and only reinstates the disqualified', async () => {
      const { contestId } = await contest();
      const participant = await participation.register(
        asLearner('leaver'),
        contestId,
      );
      const competitor = await participation.register(
        asLearner('competitor'),
        contestId,
      );
      await participation.withdraw('leaver', contestId);

      await expect(
        contests.disqualify(contestId, participant.id, 'organiser', {
          reason: 'Late',
        }),
      ).rejects.toThrow(
        new ConflictException(
          'Only a registered participant can be disqualified',
        ),
      );
      await expect(
        contests.reinstate(contestId, competitor.id, 'organiser'),
      ).rejects.toThrow(
        new ConflictException(
          'Only a disqualified participant can be reinstated',
        ),
      );
    });

    it('leaves a finalized contest and other contests alone', async () => {
      const { contestId } = await contest();
      const other = await contest();
      const participant = await participation.register(
        asLearner('finished'),
        contestId,
      );
      await db.query(`UPDATE contests SET status = 'finalized' WHERE id = $1`, [
        contestId,
      ]);

      await expect(
        contests.disqualify(contestId, participant.id, 'organiser', {
          reason: 'Late',
        }),
      ).rejects.toThrow(
        new ConflictException(
          'Participants of a finalized or cancelled contest cannot be changed',
        ),
      );
      await expect(
        contests.disqualify(other.contestId, participant.id, 'organiser', {
          reason: 'Late',
        }),
      ).rejects.toThrow(new NotFoundException('Participant not found'));
    });
  });
});
