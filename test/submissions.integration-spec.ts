import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { SubmissionStatus } from '@/common/constants.common';
import { QUEUES } from '@/modules/execution/execution-messages';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import {
  expectViolation,
  insert as insertRow,
  latestDataSource,
} from './support/database';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import {
  submissionHistoryService,
  submissionsService,
} from './support/services';

const source = [{ path: 'main.py', content: 'print(input())' }];

describe('submissions', () => {
  let db: DataSource;
  let service: SubmissionsService;
  const ids: Record<string, string> = {};

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const submission = (id: string) =>
    db.getRepository(SubmissionEntity).findOneByOrFail({ id });

  const create = (learner: string, overrides = {}) =>
    service.create(learner, {
      exerciseId: ids.exercise,
      sourceSnapshot: source,
      ...overrides,
    });

  const transition = (id: string, status: SubmissionStatus, outcome = {}) =>
    db.transaction((manager) =>
      service.transition(manager, id, status, outcome),
    );

  beforeAll(async () => {
    db = await latestDataSource();
    service = submissionsService(db);

    const moduleId = await seedModule(db);
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 2000, 10000, 256, 1000)`,
    );
    const assessmentProfileId = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, is_hidden)
       VALUES ($1, 'Hidden echo', 'output', 'hi', 'hi', true)`,
      [assessmentProfileId],
    );
    ids.exercise = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id, max_score, time_limit, assessment_overrides)
       VALUES ($1, 'Echo', 'beginner', 'published', $2, 20, 500, '{"gradingStrategy": "binary"}')`,
      [moduleId, assessmentProfileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.exercise, ids.python],
    );
    ids.noLanguage = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id) VALUES ($1, 'No language', 'beginner', 'published', $2)`,
      [moduleId, assessmentProfileId],
    );
    ids.unassessed = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status) VALUES ($1, 'Unassessed', 'beginner', 'published')`,
      [moduleId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.unassessed, ids.python],
    );
  });

  afterAll(async () => {
    await db?.destroy();
  });

  describe('submitting', () => {
    it('numbers attempts and freezes the execution and assessment context', async () => {
      await create('a');
      const created = await create('a');
      const stored = await submission(created.id);

      expect(stored).toMatchObject({
        attemptNumber: 2,
        context: 'practice',
        status: 'queued',
        maxScore: 20,
        executionProfileId: ids.python,
        executionSettings: {
          providerLanguageKey: '71',
          timeLimit: 500,
          timeout: 10000,
        },
        assessmentSettings: {
          gradingStrategy: 'binary',
          comparison: { mode: 'trimmed', caseSensitive: true },
          roundingMode: 'half_up',
          maxScore: 20,
        },
      });
      expect(stored.assessmentProfileVersionId).not.toBeNull();
    });

    it('does not return the frozen settings to the learner', async () => {
      const created = await create('a');
      const response = JSON.parse(JSON.stringify(created)) as object;

      expect(response).not.toHaveProperty('executionSettings');
      expect(response).not.toHaveProperty('assessmentSettings');
      expect(response).not.toHaveProperty('learnerReference');
      expect(created.executionProfile).toEqual({
        id: ids.python,
        language: 'python',
        languageVersion: null,
      });
    });

    it('keeps earlier submissions unchanged when the exercise changes', async () => {
      const before = await create('e');
      await db.query(`UPDATE exercises SET time_limit = 900 WHERE id = $1`, [
        ids.exercise,
      ]);
      await db.query(`UPDATE test_cases SET expected_output = 'changed'`);
      const after = await create('e');

      const [first, second] = await Promise.all([
        submission(before.id),
        submission(after.id),
      ]);

      expect(first.executionSettings?.timeLimit).toBe(500);
      expect(second.executionSettings?.timeLimit).toBe(900);
      expect(second.assessmentProfileVersionId).not.toBe(
        first.assessmentProfileVersionId,
      );
    });

    it('gives concurrent submissions distinct attempt numbers', async () => {
      const created = await Promise.all(
        Array.from({ length: 6 }, () => create('d')),
      );

      expect(
        created.map((entry) => entry.attemptNumber).sort((a, b) => a - b),
      ).toEqual([1, 2, 3, 4, 5, 6]);
    });

    describe('with a limit on running submissions', () => {
      let limited: SubmissionsService;
      const submitLimited = (learner: string, idempotencyKey?: string) =>
        limited.create(
          learner,
          { exerciseId: ids.exercise, sourceSnapshot: source },
          idempotencyKey,
        );
      const refusal = (attempt: Promise<unknown>) =>
        attempt.then(
          () => null,
          (error: HttpException) => error.getStatus(),
        );

      beforeAll(() => {
        limited = submissionsService(db, new InMemoryMessageBus(), {
          maxActivePerLearner: 2,
        });
      });

      it('refuses a submission past the limit without using up an attempt', async () => {
        await submitLimited('capped');
        const second = await submitLimited('capped');

        expect(await refusal(submitLimited('capped'))).toBe(
          HttpStatus.TOO_MANY_REQUESTS,
        );

        await transition(second.id, SubmissionStatus.CANCELLED);
        const third = await submitLimited('capped');

        expect(third.attemptNumber).toBe(3);
      });

      it('counts each learner separately', async () => {
        await submitLimited('first');
        await submitLimited('first');

        await expect(submitLimited('second')).resolves.toBeDefined();
      });

      it('still replays a submission it already accepted', async () => {
        const original = await submitLimited('replaying', 'replay-key');
        await submitLimited('replaying');

        const replay = await submitLimited('replaying', 'replay-key');

        expect(replay.id).toBe(original.id);
      });

      it('admits only as many concurrent submissions as the limit', async () => {
        const outcomes = await Promise.all(
          Array.from({ length: 5 }, () => refusal(submitLimited('rushing'))),
        );

        expect(outcomes.sort()).toEqual([429, 429, 429, null, null]);
      });
    });

    it('rejects an exercise without a language to run in', async () => {
      await expect(create('a', { exerciseId: ids.noLanguage })).rejects.toThrow(
        'This exercise has no language to run submissions in',
      );
    });

    it('rejects an exercise without an assessment', async () => {
      await expect(create('a', { exerciseId: ids.unassessed })).rejects.toThrow(
        new BadRequestException(
          'This exercise is not assessed, so it does not accept submissions',
        ),
      );
    });

    it('rejects a language from another exercise', async () => {
      const otherLanguage = await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
        [ids.noLanguage, ids.python],
      );

      await expect(
        create('a', { exerciseLanguageId: otherLanguage }),
      ).rejects.toThrow('This language is not available for the exercise');
    });
  });

  describe('idempotency', () => {
    let bus: InMemoryMessageBus;
    let idempotent: SubmissionsService;

    beforeEach(() => {
      bus = new InMemoryMessageBus();
      idempotent = submissionsService(db, bus);
    });

    const createWithKey = (learner: string, key: string, files = source) =>
      idempotent.create(
        learner,
        { exerciseId: ids.exercise, sourceSnapshot: files },
        key,
      );

    it('returns the original submission for a repeated key', async () => {
      const first = await createWithKey('retry', 'key-1');
      const again = await createWithKey('retry', 'key-1');

      expect(again.id).toBe(first.id);
      expect(again.attemptNumber).toBe(first.attemptNumber);
      expect(bus.on(QUEUES.JOBS)).toHaveLength(1);
      await expect(
        db
          .getRepository(SubmissionEntity)
          .countBy({ learnerReference: 'retry' }),
      ).resolves.toBe(1);
    });

    it('creates one submission for concurrent requests with the same key', async () => {
      const created = await Promise.all(
        Array.from({ length: 4 }, () => createWithKey('racing', 'key-2')),
      );

      expect(new Set(created.map((item) => item.id)).size).toBe(1);
      await expect(
        db
          .getRepository(SubmissionEntity)
          .countBy({ learnerReference: 'racing' }),
      ).resolves.toBe(1);
    });

    it('refuses a key reused for a different submission', async () => {
      await createWithKey('reuse', 'key-3');

      await expect(
        createWithKey('reuse', 'key-3', [
          { path: 'main.py', content: 'print(1)' },
        ]),
      ).rejects.toThrow(
        new ConflictException(
          'This Idempotency-Key was already used for a different submission',
        ),
      );
    });

    it('refuses a key reused with another language', async () => {
      const node = await insert(
        `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
         VALUES ('Node replay', 'container', 'judge0', 'javascript', '63', 'batch', 2000, 10000, 256, 1000)`,
      );
      const javascript = await insert(
        `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, false)`,
        [ids.exercise, node],
      );
      const [{ id: python }] = await db.query<{ id: string }[]>(
        `SELECT id FROM exercise_languages WHERE exercise_id = $1 AND is_default`,
        [ids.exercise],
      );
      const request = (exerciseLanguageId?: string) =>
        idempotent.create(
          'polyglot',
          {
            exerciseId: ids.exercise,
            exerciseLanguageId,
            sourceSnapshot: source,
          },
          'language-key',
        );

      const first = await request();

      await expect(request(python)).resolves.toMatchObject({ id: first.id });
      await expect(request(javascript)).rejects.toThrow(
        new ConflictException(
          'This Idempotency-Key was already used for a different submission',
        ),
      );
      await db.query(`DELETE FROM exercise_languages WHERE id = $1`, [
        javascript,
      ]);
    });

    it('scopes keys to the learner', async () => {
      const mine = await createWithKey('learner-x', 'shared-key');
      const theirs = await createWithKey('learner-y', 'shared-key');

      expect(theirs.id).not.toBe(mine.id);
    });
  });

  describe('retrieval', () => {
    it('shows the language, execution status and assessment state', async () => {
      const created = await create('reader');

      const found = await submissionHistoryService(db).findOne(
        'reader',
        created.id,
      );

      expect(found).toMatchObject({
        id: created.id,
        status: SubmissionStatus.QUEUED,
        executionProfile: { language: 'python' },
        execution: { status: 'queued', startedAt: null, completedAt: null },
        contest: null,
        assessment: null,
      });
      const body = JSON.parse(JSON.stringify(found)) as object;
      expect(body).not.toHaveProperty('learnerReference');
      expect(body).not.toHaveProperty('executionSettings');
      expect(body).not.toHaveProperty('idempotencyKey');

      const list = await submissionHistoryService(db).findAll('reader', {
        page: 1,
        limit: 10,
      });
      expect(list.items[0]).toMatchObject({
        id: created.id,
        executionProfile: { language: 'python' },
      });
      expect(JSON.parse(JSON.stringify(list.items[0]))).not.toHaveProperty(
        'sourceSnapshot',
      );
    });

    it('hides other learners submissions', async () => {
      const created = await create('owner');

      await expect(
        submissionHistoryService(db).findOne('intruder', created.id),
      ).rejects.toThrow('Submission not found');
    });
  });

  describe('lifecycle', () => {
    let id: string;

    beforeEach(async () => {
      id = (await create('lifecycle')).id;
      await db.query(`DELETE FROM execution_jobs WHERE submission_id = $1`, [
        id,
      ]);
      await db.query(
        `UPDATE submissions SET status = 'pending' WHERE id = $1`,
        [id],
      );
    });

    it('moves through the lifecycle and records completion', async () => {
      for (const status of [
        SubmissionStatus.QUEUED,
        SubmissionStatus.RUNNING,
        SubmissionStatus.EXECUTED,
        SubmissionStatus.ASSESSING,
      ]) {
        expect(await transition(id, status)).toBe(true);
      }
      expect((await submission(id)).completedAt).toBeNull();

      expect(
        await transition(id, SubmissionStatus.ACCEPTED, {
          score: 20,
          passed: true,
        }),
      ).toBe(true);

      const accepted = await submission(id);
      expect(accepted).toMatchObject({
        status: 'accepted',
        score: 20,
        passed: true,
      });
      expect(accepted.completedAt).toBeInstanceOf(Date);

      expect(await transition(id, SubmissionStatus.ASSESSING)).toBe(false);
      expect((await submission(id)).status).toBe('accepted');
    });

    it('refuses transitions the lifecycle does not allow', async () => {
      expect(await transition(id, SubmissionStatus.ACCEPTED)).toBe(false);
      expect(await transition(id, SubmissionStatus.EXECUTED)).toBe(false);
      expect((await submission(id)).status).toBe('pending');
    });

    it('applies a duplicated transition once', async () => {
      await transition(id, SubmissionStatus.QUEUED);

      const results = await Promise.all(
        Array.from({ length: 5 }, () =>
          transition(id, SubmissionStatus.RUNNING),
        ),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
    });

    it('never leaves a cancelled submission', async () => {
      await transition(id, SubmissionStatus.CANCELLED);

      expect(await transition(id, SubmissionStatus.QUEUED)).toBe(false);
      expect((await submission(id)).completedAt).toBeInstanceOf(Date);
    });
  });

  describe('constraints', () => {
    const created: Record<string, string> = {};

    const job = (submissionId: string, status: string, key: string) =>
      insert(
        `INSERT INTO execution_jobs (submission_id, execution_profile_id, status, idempotency_key)
         VALUES ($1, $2, $3, $4)`,
        [submissionId, ids.python, status, key],
      );

    beforeAll(async () => {
      created.first = (await create('constraints')).id;
      created.second = (await create('constraints')).id;
      created.other = (await create('someone-else')).id;
      await db.query(`DELETE FROM execution_jobs`);
    });

    it('rejects a score above the maximum', async () => {
      await expectViolation(
        db.query(
          `UPDATE submissions SET max_score = 10, score = 11 WHERE id = $1`,
          [created.first],
        ),
        '23514',
      );
    });

    it.each([
      ['an unknown context', `context = 'exam'`],
      ['an unknown status', `status = 'completed'`],
      ['an unknown failure reason', `failure_reason = 'wrong_answer'`],
      ['a zero attempt number', `attempt_number = 0`],
    ])('rejects %s', async (_, assignment) => {
      await expectViolation(
        db.query(`UPDATE submissions SET ${assignment} WHERE id = $1`, [
          created.first,
        ]),
        '23514',
      );
    });

    it('rejects a repeated attempt number', async () => {
      await expectViolation(
        db.query(`UPDATE submissions SET attempt_number = 1 WHERE id = $1`, [
          created.second,
        ]),
        '23505',
      );
    });

    it('accepts an idempotency key once per learner', async () => {
      await db.query(
        `UPDATE submissions SET idempotency_key = 'k1' WHERE id IN ($1, $2)`,
        [created.first, created.other],
      );

      await expectViolation(
        db.query(
          `UPDATE submissions SET idempotency_key = 'k1' WHERE id = $1`,
          [created.second],
        ),
        '23505',
      );
    });

    it('allows one active execution job per submission', async () => {
      await job(created.first, 'queued', 'first-1');

      await expectViolation(job(created.first, 'running', 'first-2'), '23505');

      await db.query(
        `UPDATE execution_jobs SET status = 'failed' WHERE idempotency_key = 'first-1'`,
      );
      await job(created.first, 'queued', 'first-2');
    });

    it('stores each run position once per job', async () => {
      const jobId = await job(created.second, 'running', 'second-1');
      const run = `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 0, 'completed')`;

      await db.query(run, [jobId]);
      await expectViolation(db.query(run, [jobId]), '23505');
      await expectViolation(
        db.query(
          `INSERT INTO execution_runs (execution_job_id, position, status) VALUES ($1, 1, 'accepted')`,
          [jobId],
        ),
        '23514',
      );
    });
  });
});
