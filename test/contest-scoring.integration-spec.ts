import { DataSource } from 'typeorm';

import {
  ContestExerciseScoreEntity,
  ContestParticipantEntity,
  ContestResultEntity,
  ContestSubmissionEntity,
} from '@/database/models/contests.models';
import { ExecutionJobEntity } from '@/database/models/execution.models';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ContestParticipationService } from '@/modules/contests/contest-participation.service';
import { syncContestEntry } from '@/modules/contests/contest-scoring';
import { LeaderboardListener } from '@/modules/contests/leaderboard-listener.service';
import { ContestsService } from '@/modules/contests/contests.service';
import { SubmissionLifecycleService } from '@/modules/submission-lifecycle/submission-lifecycle.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { asLearner } from './support/learners';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  contestParticipationService,
  contestsService,
  submissionLifecycleService,
  submissionsService,
} from './support/services';

const MINUTE = 60_000;
const minutes = (count: number) => new Date(Date.now() + count * MINUTE);
const reversed = (stdin: string | null) =>
  `${[...(stdin ?? '')].reverse().join('')}\n`;
const halfRight = (stdin: string | null) =>
  stdin === 'abc' ? 'cba\n' : 'wrong\n';
const wrong = () => 'wrong\n';

interface ExerciseSetting {
  maximum_score?: number;
  scoring_weight?: number;
}

describe('contest scoring', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let participation: ContestParticipationService;
  let lifecycle: SubmissionLifecycleService;
  let submissions: SubmissionsService;
  let contests: ContestsService;
  const ids: Record<string, string> = {};
  let learners = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const exercise = async (title: string, profileId: string) => {
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, visibility, assessment_profile_id, max_score)
       VALUES ($1, $2, 'beginner', 'published', 'contest_only', $3, 10)`,
      [ids.module, title, profileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, ids.python],
    );
    return exerciseId;
  };

  const contest = async (
    first: ExerciseSetting = {},
    second: ExerciseSetting = {},
  ) => {
    const contestId = await insert(
      `INSERT INTO contests (title, start_at, end_at, status) VALUES ('Contest', $1, $2, 'active')`,
      [minutes(-60), minutes(120)],
    );
    const entry = (exerciseId: string, setting: ExerciseSetting) =>
      insert(
        `INSERT INTO contest_exercises (contest_id, exercise_id, maximum_score, scoring_weight) VALUES ($1, $2, $3, $4)`,
        [
          contestId,
          exerciseId,
          setting.maximum_score ?? 100,
          setting.scoring_weight ?? 1,
        ],
      );
    return {
      contestId,
      first: await entry(ids.first, first),
      second: await entry(ids.second, second),
    };
  };

  const competitor = async (contestId: string) => {
    const learner = `scorer-${++learners}`;
    const { id } = await participation.register(asLearner(learner), contestId);
    return { learner, participantId: id };
  };

  const submit = (
    learner: string,
    contestId: string,
    contestExerciseId: string,
  ) =>
    participation.submit(asLearner(learner), contestId, {
      contestExerciseId,
      sourceSnapshot: [{ path: 'main.py', content: 'print(input()[::-1])' }],
    });

  const resultMessage = async (
    submissionId: string,
    stdout: (stdin: string | null) => string,
    only?: number,
  ) => {
    const job = await db.getRepository(ExecutionJobEntity).findOneOrFail({
      where: { submissionId },
      order: { attempt: 'DESC' },
    });
    const message = bus
      .on(QUEUES.JOBS)
      .findLast(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;

    return {
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed' as const,
      finishedAt: new Date().toISOString(),
      runs: message.runs.slice(0, only).map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({ stdout: stdout(run.stdin) }),
          outputTruncated: false,
        },
      })),
    };
  };

  const complete = async (
    submissionId: string,
    stdout: (stdin: string | null) => string = reversed,
    only?: number,
  ) =>
    lifecycle.handleExecutionResult(
      await resultMessage(submissionId, stdout, only),
    );

  const exerciseScore = (participantId: string, contestExerciseId: string) =>
    db.getRepository(ContestExerciseScoreEntity).findOneBy({
      contestParticipantId: participantId,
      contestExerciseId,
    });

  const result = (participantId: string) =>
    db
      .getRepository(ContestResultEntity)
      .findOneBy({ contestParticipantId: participantId });

  const ranks = async (contestId: string) => {
    const rows = await db.getRepository(ContestResultEntity).find({
      where: { contestId },
      order: { rank: 'ASC' },
    });
    return Object.fromEntries(
      rows.map((row) => [row.contestParticipantId, row.rank]),
    );
  };

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000, 0)`,
    );
    const profileId = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison, passing_percentage, feedback_visibility)
       VALUES ('Scoring', 'output_match', '{"mode": "trimmed", "caseSensitive": true}', 50, 'detailed')`,
    );
    for (const [position, input] of ['abc', 'hello'].entries()) {
      await insert(
        `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position)
         VALUES ($1, $2, 'output', $3, $4, $5)`,
        [profileId, input, input, reversed(input).trim(), position],
      );
    }
    ids.first = await exercise('First', profileId);
    ids.second = await exercise('Second', profileId);
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    participation = contestParticipationService(db, bus);
    lifecycle = submissionLifecycleService(db, bus);
    submissions = submissionsService(db, bus);
    contests = contestsService(db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('best score', () => {
    it('keeps the best of several submissions', async () => {
      const { contestId, first } = await contest();
      const { learner, participantId } = await competitor(contestId);

      const partial = await submit(learner, contestId, first);
      await complete(partial.submissionId, halfRight);
      const full = await submit(learner, contestId, first);
      await complete(full.submissionId);
      const worse = await submit(learner, contestId, first);
      await complete(worse.submissionId, wrong);

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 100,
        bestSubmissionId: full.submissionId,
        attempts: 3,
      });
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: 100,
        exercisesCompleted: 1,
        totalSubmissions: 3,
        rank: 1,
      });
    });

    it('keeps the earlier of two equal best scores', async () => {
      const { contestId, first } = await contest();
      const { learner, participantId } = await competitor(contestId);

      const earlier = await submit(learner, contestId, first);
      const later = await submit(learner, contestId, first);
      await complete(later.submissionId, halfRight);
      await complete(earlier.submissionId, halfRight);

      const score = await exerciseScore(participantId, first);
      expect(score).toMatchObject({
        score: 50,
        bestSubmissionId: earlier.submissionId,
      });
      expect(score?.achievedAt).toEqual(
        (
          await db
            .getRepository(ContestSubmissionEntity)
            .findOneByOrFail({ id: earlier.id })
        ).submittedAt,
      );
    });

    it('records a wrong answer as a zero score', async () => {
      const { contestId, first } = await contest();
      const { learner, participantId } = await competitor(contestId);

      const created = await submit(learner, contestId, first);
      await complete(created.submissionId, wrong);

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 0,
        bestSubmissionId: created.submissionId,
        attempts: 1,
      });
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: 0,
        lastImprovedAt: null,
        exercisesCompleted: 0,
      });
    });
  });

  describe('partial scores and weights', () => {
    it('sums each best score times its weight', async () => {
      const { contestId, first, second } = await contest(
        { maximum_score: 100, scoring_weight: 1 },
        { maximum_score: 50, scoring_weight: 2 },
      );
      const { learner, participantId } = await competitor(contestId);

      await complete(
        (await submit(learner, contestId, first)).submissionId,
        halfRight,
      );
      await complete((await submit(learner, contestId, second)).submissionId);

      await expect(exerciseScore(participantId, second)).resolves.toMatchObject(
        { score: 50 },
      );
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: 150,
        exercisesCompleted: 1,
        totalSubmissions: 2,
      });
    });

    it('ignores exercises weighted zero and rounds to two decimals', async () => {
      const { contestId, first, second } = await contest(
        { maximum_score: 33.33, scoring_weight: 1.5 },
        { scoring_weight: 0 },
      );
      const { learner, participantId } = await competitor(contestId);

      await complete(
        (await submit(learner, contestId, first)).submissionId,
        halfRight,
      );
      await complete((await submit(learner, contestId, second)).submissionId);

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 16.67,
      });
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: 25.01,
        exercisesCompleted: 1,
      });
    });

    it('scores neither late, failed nor cancelled submissions', async () => {
      const { contestId, first } = await contest();
      const { learner, participantId } = await competitor(contestId);

      const failed = await submit(learner, contestId, first);
      await complete(failed.submissionId, reversed, 1);
      const cancelled = await submit(learner, contestId, first);
      await submissions.cancel(learner, cancelled.submissionId);
      const scored = await submit(learner, contestId, first);
      await complete(scored.submissionId, halfRight);

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 50,
        attempts: 1,
      });

      await db.query(
        `UPDATE contest_participants SET started_at = $2, deadline_at = $3 WHERE id = $1`,
        [participantId, minutes(-50), minutes(-1)],
      );
      const late = await submit(learner, contestId, first);
      await complete(late.submissionId);

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 50,
        bestSubmissionId: scored.submissionId,
        attempts: 1,
      });
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: 50,
      });
    });
  });

  describe('ranking', () => {
    it('breaks ties by who reached the score first', async () => {
      const { contestId, first } = await contest();
      const one = await competitor(contestId);
      const two = await competitor(contestId);
      const three = await competitor(contestId);

      const early = await submit(one.learner, contestId, first);
      const late = await submit(two.learner, contestId, first);
      const half = await submit(three.learner, contestId, first);
      await complete(late.submissionId);
      await complete(half.submissionId, halfRight);
      await complete(early.submissionId);

      await expect(ranks(contestId)).resolves.toEqual({
        [one.participantId]: 1,
        [two.participantId]: 2,
        [three.participantId]: 3,
      });
    });

    it('shares a rank on an exact tie and skips the next one', async () => {
      const { contestId, first } = await contest();
      const one = await competitor(contestId);
      const two = await competitor(contestId);
      const three = await competitor(contestId);
      const four = await competitor(contestId);

      const created = [
        await submit(one.learner, contestId, first),
        await submit(two.learner, contestId, first),
      ];
      await db.query(
        `UPDATE contest_submissions SET submitted_at = $2 WHERE id = ANY($1)`,
        [created.map(({ id }) => id), minutes(-5)],
      );
      for (const { submissionId } of created) await complete(submissionId);
      await complete(
        (await submit(three.learner, contestId, first)).submissionId,
        halfRight,
      );
      await complete(
        (await submit(four.learner, contestId, first)).submissionId,
        wrong,
      );

      await expect(ranks(contestId)).resolves.toEqual({
        [one.participantId]: 1,
        [two.participantId]: 1,
        [three.participantId]: 3,
        [four.participantId]: 4,
      });
    });

    it('leaves disqualified participants unranked until reinstated', async () => {
      const { contestId, first } = await contest();
      const one = await competitor(contestId);
      const two = await competitor(contestId);

      await complete(
        (await submit(one.learner, contestId, first)).submissionId,
      );
      await complete(
        (await submit(two.learner, contestId, first)).submissionId,
        halfRight,
      );

      await contests.disqualify(contestId, one.participantId, 'staff', {
        reason: 'Plagiarism',
      });
      await expect(ranks(contestId)).resolves.toEqual({
        [one.participantId]: null,
        [two.participantId]: 1,
      });

      await contests.reinstate(contestId, one.participantId, 'staff');
      await expect(ranks(contestId)).resolves.toEqual({
        [one.participantId]: 1,
        [two.participantId]: 2,
      });
    });
  });

  describe('reliability', () => {
    it('ignores a duplicate execution result', async () => {
      const { contestId, first } = await contest();
      const { learner, participantId } = await competitor(contestId);
      const created = await submit(learner, contestId, first);
      const message = await resultMessage(created.submissionId, halfRight);

      await lifecycle.handleExecutionResult(message);
      const before = await result(participantId);
      await lifecycle.handleExecutionResult(message);
      await db.transaction((manager) =>
        syncContestEntry(manager, created.submissionId),
      );

      await expect(exerciseScore(participantId, first)).resolves.toMatchObject({
        score: 50,
        attempts: 1,
      });
      await expect(result(participantId)).resolves.toMatchObject({
        totalScore: before?.totalScore,
        totalSubmissions: 1,
        lastImprovedAt: before?.lastImprovedAt,
        rank: 1,
      });
    });

    it('announces the new standings once a score is committed', async () => {
      process.env.LEADERBOARD_PUSH_INTERVAL_MS = '20';
      const listener = new LeaderboardListener(db);
      const announced: string[] = [];
      listener.onChange((contestId) => {
        announced.push(contestId);
        return Promise.resolve();
      });
      await listener.listen();
      try {
        const { contestId, first } = await contest();
        const { learner } = await competitor(contestId);

        await complete((await submit(learner, contestId, first)).submissionId);

        const deadline = Date.now() + 3000;
        while (!announced.includes(contestId) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        expect(announced).toContain(contestId);
      } finally {
        await listener.onApplicationShutdown();
        delete process.env.LEADERBOARD_PUSH_INTERVAL_MS;
      }
    });

    it('keeps totals and ranks consistent under concurrent results', async () => {
      const { contestId, first, second } = await contest();
      const players = await Promise.all(
        Array.from({ length: 5 }, () => competitor(contestId)),
      );
      const created = [];
      for (const { learner } of players) {
        created.push(await submit(learner, contestId, first));
        created.push(await submit(learner, contestId, second));
      }

      await Promise.all(
        created.map(({ submissionId }, index) =>
          complete(submissionId, index % 4 === 0 ? halfRight : reversed),
        ),
      );

      const rows = await db
        .getRepository(ContestResultEntity)
        .find({ where: { contestId }, order: { rank: 'ASC' } });
      expect(rows.map((row) => row.totalScore)).toEqual([
        200, 200, 150, 150, 150,
      ]);
      expect(rows.map((row) => row.totalSubmissions)).toEqual([2, 2, 2, 2, 2]);
      expect(rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5]);
      const winners = rows.slice(0, 2).map((row) => row.contestParticipantId);
      expect(winners).toEqual([
        players[1].participantId,
        players[3].participantId,
      ]);
    });
  });

  describe('finalization', () => {
    it('copies the final score and rank onto each participant', async () => {
      const { contestId, first } = await contest();
      const one = await competitor(contestId);
      const two = await competitor(contestId);
      await complete(
        (await submit(one.learner, contestId, first)).submissionId,
        halfRight,
      );
      await complete(
        (await submit(two.learner, contestId, first)).submissionId,
      );
      await db.query(
        `UPDATE contests SET status = 'ended', end_at = $2 WHERE id = $1`,
        [contestId, minutes(-1)],
      );

      await contests.advance();

      const participants = await db
        .getRepository(ContestParticipantEntity)
        .findBy({ contestId });
      expect(
        Object.fromEntries(
          participants.map((row) => [
            row.id,
            { finalScore: row.finalScore, finalRank: row.finalRank },
          ]),
        ),
      ).toEqual({
        [one.participantId]: { finalScore: 50, finalRank: 2 },
        [two.participantId]: { finalScore: 100, finalRank: 1 },
      });
      const results = await db
        .getRepository(ContestResultEntity)
        .findBy({ contestId });
      expect(results.every((row) => row.finalizedAt instanceof Date)).toBe(
        true,
      );
    });
  });
});
