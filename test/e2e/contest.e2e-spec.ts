import type { Socket } from 'socket.io-client';

import { createCatalogue, createExercise, ECHO, REVERSE } from './authoring';
import { LIVE_JUDGE0, type Stack, startStack, until, USERS } from './stack';

type Learner = 'ada' | 'bob' | 'cy' | 'dee';

interface Entry {
  rank: number | null;
  learnerReference: string;
  name: string | null;
  totalScore: number;
  disqualified?: boolean;
}

interface Update {
  contestId: string;
  scope: string;
  standings: { items: Entry[] } | null;
  me: Entry | null;
}

const WINDOW_MS = LIVE_JUDGE0 ? 150_000 : 20_000;

const data = <T>(response: { body: unknown }) =>
  (response.body as { data: T }).data;

const board = (entries: Entry[]) =>
  entries.map(({ learnerReference, rank, totalScore }) => [
    learnerReference,
    rank,
    totalScore,
  ]);

describe('contest submissions and leaderboard (end to end)', () => {
  let stack: Stack;
  let contestId: string;
  let endAt: Date;
  const exercises: string[] = [];
  const participants: Record<string, string> = {};
  const pushes: Record<string, Update[]> = { ada: [], academy: [] };
  const sockets: Socket[] = [];

  const submit = async (
    learner: Learner,
    contestExerciseId: string,
    source = REVERSE,
  ) => {
    const response = await stack
      .as(learner)
      .post(`/contests/${contestId}/submissions`, {
        contestExerciseId,
        sourceSnapshot: source,
      });
    expect(response.status).toBe(201);
    const entry = data<{ id: string }>(response);

    return until(async () => {
      const current = data<{ status: string; score: number | null }>(
        await stack
          .as(learner)
          .get(`/contests/${contestId}/submissions/${entry.id}`),
      );
      return current.status === 'pending' ? undefined : current;
    });
  };

  const learnerBoard = async (learner: Learner | 'academy') =>
    data<{
      scope: string;
      standings: { items: Entry[] } | null;
      me: Entry | null;
    }>(await stack.as(learner).get(`/contests/${contestId}/leaderboard`));

  const lastPush = (
    watcher: 'ada' | 'academy',
    check: (update: Update) => boolean,
  ) =>
    until(() => {
      const update = pushes[watcher].at(-1);
      return update && check(update) ? update : undefined;
    });

  beforeAll(async () => {
    stack = await startStack();
    const academy = stack.as('academy');
    const catalogue = await createCatalogue(academy);
    const exerciseIds = [
      await createExercise(academy, catalogue, {
        title: 'Contest: reverse',
        visibility: 'contest_only',
      }),
      await createExercise(academy, catalogue, {
        title: 'Contest: reverse again',
        visibility: 'contest_only',
      }),
    ];

    endAt = new Date(Date.now() + WINDOW_MS);
    const contest = data<{ id: string; status: string }>(
      await academy
        .post('/contests', {
          title: 'Weekly sprint',
          startAt: new Date(Date.now() - 60_000).toISOString(),
          endAt: endAt.toISOString(),
          leaderboardVisibility: 'live',
          submissionLimit: 5,
        })
        .expect(201),
    );
    contestId = contest.id;
    expect(contest.status).toBe('draft');

    for (const exerciseId of exerciseIds) {
      const created = data<{ id: string }>(
        await academy
          .post(`/contests/${contestId}/exercises`, {
            exerciseId,
            maximumScore: 100,
          })
          .expect(201),
      );
      exercises.push(created.id);
    }
    await expect(
      academy.post(`/contests/${contestId}/publish`).then(data),
    ).resolves.toMatchObject({ status: 'active' });

    for (const learner of ['ada', 'bob', 'cy', 'dee'] as Learner[]) {
      const registered = data<{ id: string }>(
        await stack
          .as(learner)
          .post(`/contests/${contestId}/registration`)
          .expect(201),
      );
      participants[learner] = registered.id;
    }

    for (const watcher of ['ada', 'academy'] as const) {
      const socket = await stack.connect(watcher);
      sockets.push(socket);
      socket.on('leaderboard:update', (update: Update) =>
        pushes[watcher].push(update),
      );
      await expect(
        socket.emitWithAck('leaderboard:join', { contestId }),
      ).resolves.toMatchObject({ success: true });
    }
  });

  afterAll(async () => {
    await stack?.close();
  });

  it('reveals the exercises to participants once the contest is active', async () => {
    const contest = data<{ exercises: { id: string }[] }>(
      await stack.as('ada').get(`/contests/${contestId}`).expect(200),
    );

    expect(contest.exercises.map((exercise) => exercise.id).sort()).toEqual(
      [...exercises].sort(),
    );
  });

  it('scores the best submission and ranks ties by who got there first', async () => {
    await expect(submit('bob', exercises[0])).resolves.toMatchObject({
      status: 'scored',
      score: 100,
    });
    await expect(submit('ada', exercises[0], ECHO)).resolves.toMatchObject({
      status: 'scored',
      score: 0,
    });
    await expect(submit('ada', exercises[0])).resolves.toMatchObject({
      score: 100,
    });
    await expect(submit('ada', exercises[0], ECHO)).resolves.toMatchObject({
      score: 0,
    });
    await submit('cy', exercises[0]);
    await submit('cy', exercises[1]);

    const view = await learnerBoard('ada');
    expect(view.scope).toBe('full');
    expect(board(view.standings!.items)).toEqual([
      ['cy', 1, 200],
      ['bob', 2, 100],
      ['ada', 3, 100],
    ]);
    expect(view.standings!.items[0]).toMatchObject({ name: USERS.cy.name });
    expect(view.me).toMatchObject({ rank: 3, totalScore: 100 });
  });

  it('pushes the new standings to everyone watching', async () => {
    const update = await lastPush(
      'ada',
      (push) => push.me?.rank === 3 && push.standings?.items.length === 3,
    );

    expect(board(update.standings!.items)).toEqual([
      ['cy', 1, 200],
      ['bob', 2, 100],
      ['ada', 3, 100],
    ]);
    await lastPush(
      'academy',
      (push) => push.scope === 'staff' && push.standings?.items.length === 3,
    );
  });

  it('drops a disqualified participant from the board and reranks', async () => {
    await stack
      .as('academy')
      .post(
        `/contests/${contestId}/participants/${participants.cy}/disqualify`,
        { reason: 'Shared their solution' },
      )
      .expect(200);

    const update = await lastPush('ada', (push) => push.me?.rank === 2);
    expect(board(update.standings!.items)).toEqual([
      ['bob', 1, 100],
      ['ada', 2, 100],
    ]);
    const staff = await learnerBoard('academy');
    expect(staff.standings!.items.at(-1)).toMatchObject({
      learnerReference: 'cy',
      rank: null,
      disqualified: true,
    });
    await stack
      .as('cy')
      .post(`/contests/${contestId}/submissions`, {
        contestExerciseId: exercises[1],
        sourceSnapshot: REVERSE,
      })
      .expect(403);
  });

  it('refuses submissions after the end and finalizes the results', async () => {
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(endAt.getTime() - Date.now() + 500, 0)),
    );

    await stack
      .as('dee')
      .post(`/contests/${contestId}/submissions`, {
        contestExerciseId: exercises[0],
        sourceSnapshot: REVERSE,
      })
      .expect(400);

    await stack.tick();

    const contest = data<{ status: string }>(
      await stack.as('academy').get(`/contests/${contestId}`),
    );
    expect(contest.status).toBe('finalized');
    const roster = data<
      {
        learnerReference: string;
        finalRank: number | null;
        finalScore: number | null;
      }[]
    >(await stack.as('academy').get(`/contests/${contestId}/participants`));
    expect(
      Object.fromEntries(
        roster.map((entry) => [
          entry.learnerReference,
          [entry.finalRank, entry.finalScore],
        ]),
      ),
    ).toEqual({
      bob: [1, 100],
      ada: [2, 100],
      cy: [null, 200],
      dee: [null, null],
    });
  });
});
