import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ContestEventType,
  ContestStatus,
  ContestVisibility,
} from '@/common/constants.common';
import {
  ContestEntity,
  ContestEventEntity,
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

describe('contest lifecycle', () => {
  let db: DataSource;
  let contests: ContestsService;
  let participation: ContestParticipationService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const draft = async (
    schedule: Partial<CreateContestDto> = {},
    exerciseId: string | null = ids.ready,
  ) => {
    const contest = await contests.create(
      Object.assign(new CreateContestDto(), {
        title: 'Contest',
        startAt: minutes(60),
        endAt: minutes(180),
        ...schedule,
      }),
    );
    if (exerciseId) {
      await contests.addExercise(contest.id, { exerciseId });
    }
    return contest.id;
  };

  const published = async (schedule: Partial<CreateContestDto> = {}) => {
    const id = await draft(schedule);
    await contests.publish(id);
    return id;
  };

  const status = async (id: string) =>
    (await db.getRepository(ContestEntity).findOneByOrFail({ id })).status;

  const events = (contestId: string) =>
    db.getRepository(ContestEventEntity).find({
      where: { contestId },
      order: { createdAt: 'ASC' },
    });

  const setSchedule = (id: string, columns: Record<string, Date>) =>
    db.query(
      `UPDATE contests SET ${Object.keys(columns)
        .map((column, index) => `${column} = $${index + 2}`)
        .join(', ')} WHERE id = $1`,
      [id, ...Object.values(columns)],
    );

  beforeAll(async () => {
    db = await latestDataSource();
    contests = contestsService(db);
    participation = contestParticipationService(db);

    const moduleId = await seedModule(db);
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
    ids.ready = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id)
       VALUES ($1, 'Ready', 'beginner', 'published', 'contest_only', $2)`,
      [moduleId, profile],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.ready, python],
    );
    ids.unready = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'Unready', 'beginner', 'draft')`,
      [moduleId],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('drafts', () => {
    it('always starts as a draft that academy users can edit', async () => {
      const id = await draft();

      await expect(status(id)).resolves.toBe(ContestStatus.DRAFT);
      await expect(
        contests.update(id, { title: 'Renamed', durationMinutes: 30 }),
      ).resolves.toMatchObject({ title: 'Renamed', durationMinutes: 30 });
    });

    it('refuses to publish a contest whose exercises are not ready', async () => {
      const empty = await draft({}, null);
      const unready = await draft({}, ids.unready);

      await expect(contests.publish(empty)).rejects.toThrow(
        new BadRequestException([
          'A contest needs at least one exercise to be published',
        ]),
      );
      await expect(contests.publish(unready)).rejects.toThrow(
        new BadRequestException([
          '"Unready" is not published',
          '"Unready" has no assessment profile',
          '"Unready" has no language to run submissions in',
        ]),
      );
      await expect(status(unready)).resolves.toBe(ContestStatus.DRAFT);
    });

    it('refuses to publish a contest that has already ended', async () => {
      const id = await draft({ startAt: minutes(-120), endAt: minutes(-60) });

      await expect(contests.publish(id)).rejects.toThrow(
        new BadRequestException(['This contest has already ended']),
      );
    });
  });

  describe('publishing', () => {
    it('publishes a contest and records it', async () => {
      const id = await published();

      await expect(status(id)).resolves.toBe(ContestStatus.PUBLISHED);
      await expect(events(id)).resolves.toMatchObject([
        {
          eventType: ContestEventType.CONTEST_PUBLISHED,
          eventData: { status: ContestStatus.PUBLISHED },
        },
      ]);
    });

    it.each([
      [
        'scheduled once registration has closed',
        { registrationEndAt: minutes(-5) },
        ContestStatus.SCHEDULED,
      ],
      [
        'active once it has started',
        { startAt: minutes(-5) },
        ContestStatus.ACTIVE,
      ],
    ])('publishes it as %s', async (_case, schedule, expected) => {
      await expect(status(await published(schedule))).resolves.toBe(expected);
    });

    it('locks the contest and its exercises once published', async () => {
      const id = await published();
      const [{ id: contestExerciseId }] = await db.query<{ id: string }[]>(
        `SELECT id FROM contest_exercises WHERE contest_id = $1`,
        [id],
      );
      const locked = new ConflictException(
        'Only draft contests can be changed',
      );

      await expect(contests.update(id, { title: 'Late edit' })).rejects.toThrow(
        locked,
      );
      await expect(
        contests.addExercise(id, { exerciseId: ids.unready }),
      ).rejects.toThrow(locked);
      await expect(
        contests.updateExercise(id, contestExerciseId, { maximumScore: 50 }),
      ).rejects.toThrow(locked);
      await expect(
        contests.removeExercise(id, contestExerciseId),
      ).rejects.toThrow(locked);
      await expect(contests.publish(id)).rejects.toThrow(locked);
    });
  });

  describe('unpublishing and cancelling', () => {
    it('returns an untouched contest to draft before it starts', async () => {
      const id = await published();

      await expect(contests.unpublish(id)).resolves.toMatchObject({
        status: ContestStatus.DRAFT,
      });
      await expect(
        contests.update(id, { title: 'Fixed' }),
      ).resolves.toBeDefined();
    });

    it('keeps a contest published once someone has registered or it has started', async () => {
      const registered = await published();
      await participation.register(asLearner('early-bird'), registered);
      const running = await published({ startAt: minutes(-5) });

      await expect(contests.unpublish(registered)).rejects.toThrow(
        new ConflictException(
          'A contest with registered participants cannot be unpublished',
        ),
      );
      await expect(contests.unpublish(running)).rejects.toThrow(
        new ConflictException(
          'Only a published contest that has not started can be unpublished',
        ),
      );
    });

    it('cancels a contest before it starts and records why', async () => {
      const id = await published();

      await expect(
        contests.cancel(id, 'organiser', { reason: ' Clash with exams ' }),
      ).resolves.toMatchObject({ status: ContestStatus.CANCELLED });
      expect((await events(id)).at(-1)).toMatchObject({
        eventType: ContestEventType.CONTEST_CANCELLED,
        eventData: { cancelledBy: 'organiser', reason: 'Clash with exams' },
      });
      await expect(
        participation.register(asLearner('too-late'), id),
      ).rejects.toThrow('Registration for this contest is closed');
      await expect(contests.remove(id)).resolves.toBeUndefined();
    });

    it('cancels a draft at any time', async () => {
      const id = await draft({ startAt: minutes(-60), endAt: minutes(60) });

      await expect(contests.cancel(id, 'organiser', {})).resolves.toMatchObject(
        { status: ContestStatus.CANCELLED },
      );
    });

    it('refuses to cancel a contest that has started', async () => {
      const id = await published({ startAt: minutes(-5) });

      await expect(contests.cancel(id, 'organiser', {})).rejects.toThrow(
        new ConflictException(
          'Only a contest that has not started can be cancelled',
        ),
      );
    });
  });

  describe('scheduler', () => {
    it('moves a contest through its schedule and finalizes it', async () => {
      const id = await published({ registrationEndAt: minutes(30) });

      await contests.advance();
      await expect(status(id)).resolves.toBe(ContestStatus.PUBLISHED);

      await contests.advance(minutes(30));
      await expect(status(id)).resolves.toBe(ContestStatus.SCHEDULED);

      await contests.advance(minutes(60));
      await expect(status(id)).resolves.toBe(ContestStatus.ACTIVE);

      await contests.advance(minutes(180));
      await expect(status(id)).resolves.toBe(ContestStatus.FINALIZED);

      expect(
        (await events(id)).map(({ eventType, eventData }) => [
          eventType,
          eventData,
        ]),
      ).toEqual([
        [ContestEventType.CONTEST_PUBLISHED, { status: 'published' }],
        [
          ContestEventType.STATUS_CHANGED,
          { from: 'published', to: 'scheduled' },
        ],
        [ContestEventType.STATUS_CHANGED, { from: 'scheduled', to: 'active' }],
        [ContestEventType.STATUS_CHANGED, { from: 'active', to: 'ended' }],
        [ContestEventType.RESULTS_FINALIZED, {}],
      ]);
    });

    it('records each step once when several instances advance at the same time', async () => {
      const id = await published({ startAt: minutes(-5) });

      await Promise.all(
        Array.from({ length: 4 }, () => contests.advance(minutes(180))),
      );

      await expect(status(id)).resolves.toBe(ContestStatus.FINALIZED);
      expect((await events(id)).map(({ eventType }) => eventType)).toEqual([
        ContestEventType.CONTEST_PUBLISHED,
        ContestEventType.STATUS_CHANGED,
        ContestEventType.RESULTS_FINALIZED,
      ]);
    });

    it('leaves drafts and cancelled contests alone', async () => {
      const drafted = await draft({
        startAt: minutes(-60),
        endAt: minutes(-1),
      });
      const cancelled = await published();
      await contests.cancel(cancelled, 'organiser', {});

      await contests.advance(minutes(240));

      await expect(status(drafted)).resolves.toBe(ContestStatus.DRAFT);
      await expect(status(cancelled)).resolves.toBe(ContestStatus.CANCELLED);
    });

    it('waits for every contest submission to finish before finalizing', async () => {
      const id = await published({ startAt: minutes(-5) });
      const [{ id: contestExerciseId }] = await db.query<{ id: string }[]>(
        `SELECT id FROM contest_exercises WHERE contest_id = $1`,
        [id],
      );
      await participation.register(asLearner('competitor'), id);
      const entry = await participation.submit(asLearner('competitor'), id, {
        contestExerciseId,
        sourceSnapshot: [{ path: 'main.py', content: 'print(input())' }],
      });
      await setSchedule(id, { end_at: minutes(-1) });

      await contests.advance();
      await expect(status(id)).resolves.toBe(ContestStatus.ENDED);

      await db.query(
        `UPDATE submissions SET status = 'accepted' WHERE id = $1`,
        [entry.submissionId],
      );
      await contests.advance();
      await expect(status(id)).resolves.toBe(ContestStatus.FINALIZED);
    });
  });

  describe('invite codes', () => {
    it('can be rotated until the contest ends', async () => {
      const id = await published({ visibility: ContestVisibility.PRIVATE });

      await expect(contests.rotateInviteCode(id)).resolves.toHaveProperty(
        'inviteCode',
      );

      await contests.advance(minutes(240));
      await expect(contests.rotateInviteCode(id)).rejects.toThrow(
        new ConflictException(
          'The invite code of a finished contest cannot be changed',
        ),
      );
    });
  });
});
