import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { DataSource } from 'typeorm';

import { Permission, Role } from '@/common/constants.common';
import { AuthService } from '@/modules/auth/auth.service';
import { LeaderboardScope } from '@/modules/contests/contest-leaderboard';
import { ContestLeaderboardService } from '@/modules/contests/contest-leaderboard.service';
import {
  announceLeaderboard,
  rankContest,
} from '@/modules/contests/contest-scoring';
import {
  LEADERBOARD_UPDATE,
  LeaderboardGateway,
} from '@/modules/contests/leaderboard.gateway';
import { LeaderboardListener } from '@/modules/contests/leaderboard-listener.service';
import type { AuthUser } from '@/types/auth';
import { insert as insertRow, latestDataSource } from './support/database';
import { seedModule } from './support/seed';
import { contestLeaderboardService } from './support/services';

const MINUTE = 60_000;
const minutes = (count: number) => new Date(Date.now() + count * MINUTE);
const page = { page: 1, limit: 20 };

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

const academy = user('board-staff', [Permission.ACADEMY]);
const spectator = user('board-spectator');

interface Standing {
  learner: string;
  total: number;
  improvedMinutesAgo?: number;
  status?: string;
  scores?: number[];
}

const until = async (check: () => boolean, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

describe('contest leaderboard', () => {
  let db: DataSource;
  let leaderboard: ContestLeaderboardService;
  const ids: Record<string, string> = {};
  let contests = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const contest = async (columns: Record<string, unknown> = {}) => {
    const values = {
      title: `Board ${++contests}`,
      start_at: minutes(-60),
      end_at: minutes(60),
      status: 'active',
      ...columns,
    };
    const names = Object.keys(values);
    const contestId = await insert(
      `INSERT INTO contests (${names.join(', ')})
       VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')})`,
      Object.values(values),
    );
    const exercises = [];
    for (const exerciseId of [ids.first, ids.second]) {
      exercises.push(
        await insert(
          `INSERT INTO contest_exercises (contest_id, exercise_id) VALUES ($1, $2)`,
          [contestId, exerciseId],
        ),
      );
    }
    return { contestId, exercises };
  };

  const standings = async (
    contestId: string,
    exercises: string[],
    rows: Standing[],
  ) => {
    const participants: Record<string, string> = {};
    for (const row of rows) {
      const participantId = await insert(
        `INSERT INTO contest_participants (contest_id, learner_reference, display_name, avatar_seed, status, started_at, deadline_at, disqualified_at, disqualification_reason)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          contestId,
          row.learner,
          `Name of ${row.learner}`,
          `seed-${row.learner}`,
          row.status ?? 'active',
          minutes(-60),
          minutes(60),
          row.status === 'disqualified' ? new Date() : null,
          row.status === 'disqualified' ? 'Plagiarism' : null,
        ],
      );
      participants[row.learner] = participantId;
      for (const [index, score] of (row.scores ?? []).entries()) {
        await insert(
          `INSERT INTO contest_exercise_scores (contest_participant_id, contest_exercise_id, score, achieved_at, attempts)
           VALUES ($1, $2, $3, $4, 1)`,
          [participantId, exercises[index], score, minutes(-30)],
        );
      }
      await insert(
        `INSERT INTO contest_results (contest_id, contest_participant_id, total_score, last_improved_at, total_submissions)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          contestId,
          participantId,
          row.total,
          row.improvedMinutesAgo === undefined
            ? null
            : minutes(-row.improvedMinutesAgo),
          row.scores?.length ?? 0,
        ],
      );
    }
    await db.transaction((manager) => rankContest(manager, contestId));
    return participants;
  };

  const board = async (columns: Record<string, unknown> = {}) => {
    const { contestId, exercises } = await contest(columns);
    const participants = await standings(contestId, exercises, [
      {
        learner: 'board-ada',
        total: 150,
        improvedMinutesAgo: 20,
        scores: [100, 50],
      },
      {
        learner: 'board-bob',
        total: 150,
        improvedMinutesAgo: 10,
        scores: [50, 100],
      },
      {
        learner: 'board-cy',
        total: 200,
        improvedMinutesAgo: 5,
        status: 'disqualified',
        scores: [100, 100],
      },
      { learner: 'board-dee', total: 0 },
    ]);
    return { contestId, exercises, participants };
  };

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);
    for (const title of ['first', 'second']) {
      ids[title] = await insert(
        `INSERT INTO exercises (module_id, title, difficulty, status, visibility, max_score)
         VALUES ($1, $2, 'beginner', 'published', 'contest_only', 10)`,
        [ids.module, `Board ${title}`],
      );
    }
  });

  beforeEach(() => {
    leaderboard = contestLeaderboardService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('retrieval', () => {
    it('ranks a live board for learners and leaves disqualified participants off', async () => {
      const { contestId, exercises, participants } = await board();

      const view = await leaderboard.view(contestId, user('board-bob'), page);

      expect(view.scope).toBe(LeaderboardScope.FULL);
      expect(view.standings?.items).toEqual([
        {
          rank: 1,
          participantId: participants['board-ada'],
          learnerReference: 'board-ada',
          name: 'Name of board-ada',
          avatarSeed: 'seed-board-ada',
          avatarUrl: null,
          totalScore: 150,
          lastImprovedAt: expect.any(Date),
          exercisesCompleted: 0,
          totalSubmissions: 2,
          exercises: [
            expect.objectContaining({
              contestExerciseId: exercises[0],
              score: 100,
              attempts: 1,
            }),
            expect.objectContaining({
              contestExerciseId: exercises[1],
              score: 50,
            }),
          ],
        },
        expect.objectContaining({ rank: 2, learnerReference: 'board-bob' }),
        expect.objectContaining({
          rank: 3,
          learnerReference: 'board-dee',
          exercises: [],
        }),
      ]);
      expect(view.standings?.meta).toMatchObject({ total: 3, page: 1 });
      expect(view.me).toMatchObject({
        rank: 2,
        learnerReference: 'board-bob',
        disqualified: false,
      });
      expect(view.serverTime).toBeInstanceOf(Date);
    });

    it('shows academy users everyone, flagging the disqualified', async () => {
      const { contestId } = await board();

      const view = await leaderboard.view(contestId, academy, page);

      expect(view.scope).toBe(LeaderboardScope.STAFF);
      expect(
        view.standings?.items.map(
          ({ learnerReference, rank, disqualified }) => ({
            learnerReference,
            rank,
            disqualified,
          }),
        ),
      ).toEqual([
        { learnerReference: 'board-ada', rank: 1, disqualified: false },
        { learnerReference: 'board-bob', rank: 2, disqualified: false },
        { learnerReference: 'board-dee', rank: 3, disqualified: false },
        { learnerReference: 'board-cy', rank: null, disqualified: true },
      ]);
      expect(view.me).toBeNull();
    });

    it('never exposes participant details beyond the standing', async () => {
      const { contestId } = await board();

      const view = await leaderboard.view(contestId, academy, page);
      const keys = new Set(
        view.standings?.items.flatMap((entry) => Object.keys(entry)),
      );

      for (const key of [
        'disqualificationReason',
        'email',
        'deadlineAt',
        'contestParticipant',
        'finalScore',
      ]) {
        expect(keys).not.toContain(key);
      }
    });

    it('pages through the board', async () => {
      const { contestId } = await board();

      const view = await leaderboard.view(contestId, spectator, {
        page: 2,
        limit: 2,
      });

      expect(
        view.standings?.items.map((entry) => entry.learnerReference),
      ).toEqual(['board-dee']);
      expect(view.standings?.meta).toMatchObject({
        total: 3,
        hasPrevious: true,
        hasNext: false,
      });
    });

    it('lets spectators watch a public contest', async () => {
      const { contestId } = await board();

      const view = await leaderboard.view(contestId, spectator, page);

      expect(view.scope).toBe(LeaderboardScope.FULL);
      expect(view.me).toBeNull();
    });

    it('hides the board of a private contest from outsiders', async () => {
      const { contestId } = await board({
        visibility: 'private',
        invite_code: `board-invite-${contests}`,
      });

      await expect(
        leaderboard.view(contestId, spectator, page),
      ).rejects.toThrow(NotFoundException);
      await expect(
        leaderboard.view(contestId, user('board-ada'), page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.FULL,
      });
    });

    it('shows learners only their own standing until an after-end contest is over', async () => {
      const { contestId } = await board({
        leaderboard_visibility: 'after_end',
      });

      await expect(
        leaderboard.view(contestId, user('board-bob'), page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.OWN,
        standings: null,
        me: { rank: 2, totalScore: 150 },
      });
      await expect(
        leaderboard.view(contestId, spectator, page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.OWN,
        standings: null,
        me: null,
      });

      await db.query(`UPDATE contests SET end_at = $2 WHERE id = $1`, [
        contestId,
        minutes(-1),
      ]);

      await expect(
        leaderboard.view(contestId, user('board-bob'), page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.FULL,
        standings: { meta: { total: 3 } },
      });
    });

    it('never shows learners a hidden board, even once finalized', async () => {
      const { contestId } = await board({
        leaderboard_visibility: 'hidden',
        status: 'finalized',
        end_at: minutes(-1),
      });

      await expect(
        leaderboard.view(contestId, user('board-ada'), page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.OWN,
        standings: null,
        me: { rank: 1 },
      });
      await expect(
        leaderboard.view(contestId, academy, page),
      ).resolves.toMatchObject({
        scope: LeaderboardScope.STAFF,
        standings: { meta: { total: 4 } },
      });
    });

    it('tells a disqualified learner their own standing', async () => {
      const { contestId } = await board();

      await expect(
        leaderboard.view(contestId, user('board-cy'), page),
      ).resolves.toMatchObject({
        me: { rank: null, disqualified: true, totalScore: 200 },
      });
    });
  });

  describe('change notifications', () => {
    let listener: LeaderboardListener;
    let received: string[];

    beforeEach(async () => {
      process.env.LEADERBOARD_PUSH_INTERVAL_MS = '50';
      listener = new LeaderboardListener(db);
      received = [];
      listener.onChange((contestId) => {
        received.push(contestId);
        return Promise.resolve();
      });
      await listener.listen();
    });

    afterEach(async () => {
      await listener.onApplicationShutdown();
      delete process.env.LEADERBOARD_PUSH_INTERVAL_MS;
    });

    it('announces a change only once it is committed', async () => {
      const { contestId } = await contest();
      let committed = false;

      await db.transaction(async (manager) => {
        await announceLeaderboard(manager, contestId);
        await new Promise((resolve) => setTimeout(resolve, 150));
        expect(received).not.toContain(contestId);
        committed = true;
      });

      expect(committed).toBe(true);
      await until(() => received.includes(contestId));
    });

    it('drops the announcement of a rolled back change', async () => {
      const { contestId } = await contest();

      await expect(
        db.transaction(async (manager) => {
          await announceLeaderboard(manager, contestId);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');

      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(received).not.toContain(contestId);
    });

    it('coalesces a burst of changes into one push', async () => {
      const { contestId } = await contest();

      await Promise.all(
        Array.from({ length: 10 }, () =>
          db.transaction((manager) => announceLeaderboard(manager, contestId)),
        ),
      );

      await until(() => received.includes(contestId));
      await new Promise((resolve) => setTimeout(resolve, 150));
      expect(received.filter((id) => id === contestId)).toHaveLength(1);
    });

    it('announces every re-ranking', async () => {
      const { contestId } = await contest();

      await db.transaction((manager) => rankContest(manager, contestId));

      await until(() => received.includes(contestId));
    });
  });

  describe('live updates', () => {
    let app: INestApplication;
    let url: string;
    const sockets: Socket[] = [];
    const tokens: Record<string, AuthUser> = {
      'learner-token': user('board-bob'),
      'spectator-token': spectator,
      'staff-token': academy,
    };

    const connect = async (token?: string) => {
      const socket = io(url, {
        auth: token ? { token } : {},
        transports: ['websocket'],
        forceNew: true,
      });
      sockets.push(socket);
      await new Promise<void>((resolve, reject) => {
        socket.once('connect', () => resolve());
        socket.once('connect_error', reject);
      });
      return socket;
    };

    const join = (socket: Socket, contestId: unknown) =>
      socket.emitWithAck('leaderboard:join', { contestId });

    const updates = (socket: Socket) => {
      const seen: Record<string, unknown>[] = [];
      socket.on(LEADERBOARD_UPDATE, (payload: Record<string, unknown>) =>
        seen.push(payload),
      );
      return seen;
    };

    beforeAll(async () => {
      process.env.LEADERBOARD_PUSH_INTERVAL_MS = '50';
      const moduleRef = await Test.createTestingModule({
        providers: [
          LeaderboardGateway,
          LeaderboardListener,
          { provide: DataSource, useValue: db },
          {
            provide: ContestLeaderboardService,
            useValue: contestLeaderboardService(db),
          },
          {
            provide: AuthService,
            useValue: {
              authenticate: (token: string) =>
                tokens[token]
                  ? Promise.resolve(tokens[token])
                  : Promise.reject(new Error('Invalid or expired token')),
            },
          },
        ],
      }).compile();
      app = moduleRef.createNestApplication();
      await app.listen(0, '127.0.0.1');
      const { port } = app.getHttpServer().address() as AddressInfo;
      url = `http://127.0.0.1:${port}/leaderboard`;
    });

    afterEach(() => {
      for (const socket of sockets.splice(0)) socket.disconnect();
    });

    afterAll(async () => {
      await app?.close();
      delete process.env.LEADERBOARD_PUSH_INTERVAL_MS;
    });

    it('refuses connections without a valid token', async () => {
      await expect(connect()).rejects.toThrow('No token provided');
      await expect(connect('stolen')).rejects.toThrow('Authentication failed');
    });

    it('answers a join with the current board', async () => {
      const { contestId } = await board();
      const socket = await connect('learner-token');

      await expect(join(socket, contestId)).resolves.toMatchObject({
        success: true,
        data: {
          contestId,
          scope: LeaderboardScope.FULL,
          standings: { meta: { total: 3 } },
          me: { learnerReference: 'board-bob', rank: 2 },
        },
      });
    });

    it('refuses to join an invalid, unknown or invisible contest', async () => {
      const socket = await connect('spectator-token');
      const { contestId } = await board({
        visibility: 'private',
        invite_code: `board-invite-${contests}`,
      });

      await expect(join(socket, 'nope')).resolves.toEqual({
        success: false,
        error: { statusCode: 400, message: 'Invalid contestId' },
      });
      await expect(join(socket, contestId)).resolves.toEqual({
        success: false,
        error: { statusCode: 404, message: 'Contest not found' },
      });
    });

    it('pushes the new standings to everyone watching once scores change', async () => {
      const { contestId, participants } = await board();
      const learner = await connect('learner-token');
      const staff = await connect('staff-token');
      await join(learner, contestId);
      await join(staff, contestId);
      const learnerUpdates = updates(learner);
      const staffUpdates = updates(staff);

      await db.query(
        `UPDATE contest_results SET total_score = 300, last_improved_at = now() WHERE contest_participant_id = $1`,
        [participants['board-bob']],
      );
      await db.transaction((manager) => rankContest(manager, contestId));

      await until(() => learnerUpdates.length > 0 && staffUpdates.length > 0);
      expect(learnerUpdates[0]).toMatchObject({
        contestId,
        scope: LeaderboardScope.FULL,
        standings: {
          items: [
            { learnerReference: 'board-bob', rank: 1, totalScore: 300 },
            { learnerReference: 'board-ada', rank: 2 },
            { learnerReference: 'board-dee', rank: 3 },
          ],
        },
        me: { learnerReference: 'board-bob', rank: 1 },
      });
      expect(
        (
          staffUpdates[0].standings as { items: { learnerReference: string }[] }
        ).items.map((entry) => entry.learnerReference),
      ).toEqual(['board-bob', 'board-ada', 'board-dee', 'board-cy']);
    });

    it('pushes only their own standing when learners cannot see the board', async () => {
      const { contestId, participants } = await board({
        leaderboard_visibility: 'hidden',
      });
      const learner = await connect('learner-token');
      const watcher = await connect('spectator-token');
      await join(learner, contestId);
      await join(watcher, contestId);
      const learnerUpdates = updates(learner);
      const watcherUpdates = updates(watcher);

      await db.query(
        `UPDATE contest_results SET total_score = 300, last_improved_at = now() WHERE contest_participant_id = $1`,
        [participants['board-bob']],
      );
      await db.transaction((manager) => rankContest(manager, contestId));

      await until(() => learnerUpdates.length > 0 && watcherUpdates.length > 0);
      expect(learnerUpdates[0]).toMatchObject({
        scope: LeaderboardScope.OWN,
        standings: null,
        me: { rank: 1, totalScore: 300 },
      });
      expect(watcherUpdates[0]).toMatchObject({
        scope: LeaderboardScope.OWN,
        standings: null,
        me: null,
      });
    });

    it('stops pushing after leaving', async () => {
      const { contestId } = await board();
      const socket = await connect('learner-token');
      await join(socket, contestId);
      const seen = updates(socket);

      await expect(
        socket.emitWithAck('leaderboard:leave', { contestId }),
      ).resolves.toEqual({
        success: true,
        data: null,
      });
      await db.transaction((manager) => rankContest(manager, contestId));

      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(seen).toHaveLength(0);
    });
  });
});
