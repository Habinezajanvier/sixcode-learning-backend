import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AssessmentFailureReason,
  AssessmentStatus,
  ExecutionRunStatus,
  GradingStrategy,
  TestCaseResultStatus,
  TestFailureReason,
} from '@/common/constants.common';
import {
  AssessmentResultEntity,
  TestCaseResultEntity,
} from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { AssessmentService } from '@/modules/assessment/assessment.service';
import {
  PYTHON_HARNESS_FILE,
  RESULT_MARKER,
} from '@/modules/assessment/function-harness';
import {
  type ExecutionJobMessage,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import { ExecutionJobsService } from '@/modules/execution-jobs/execution-jobs.service';
import { SubmissionsService } from '@/modules/submissions/submissions.service';
import { insert as insertRow, latestDataSource } from './support/database';
import { providerResult } from './support/execution';
import { InMemoryMessageBus } from './support/message-bus';
import { seedModule } from './support/seed';
import { executionJobsService, submissionsService } from './support/services';

describe('assessment orchestration', () => {
  let db: DataSource;
  let bus: InMemoryMessageBus;
  let submissions: SubmissionsService;
  let jobs: ExecutionJobsService;
  const assessment = new AssessmentService();
  const ids: Record<string, string> = {};
  let learners = 0;

  const insert = (sql: string, params: unknown[] = []) =>
    insertRow(db, sql, params);

  const exercise = async (
    profileId: string | null,
    executionProfileId: string,
  ) => {
    const exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id)
       VALUES ($1, 'Exercise', 'beginner', 'published', $2)`,
      [ids.module, profileId],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, executionProfileId],
    );
    return exerciseId;
  };

  const submit = (exerciseId: string, path: string, content: string) =>
    submissions.create(`learner-${++learners}`, {
      exerciseId,
      sourceSnapshot: [{ path, content }],
    });

  const execute = async (
    submissionId: string,
    stdout: (stdin: string | null) => string,
  ) => {
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId });
    const message = bus
      .on(QUEUES.JOBS)
      .find(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;
    const base = {
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
    };

    await jobs.handleResult({
      ...base,
      type: 'started',
      startedAt: new Date().toISOString(),
      leaseMs: 60_000,
    });
    await jobs.handleResult({
      ...base,
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: message.runs.map((run) => ({
        position: run.position,
        testCaseId: run.testCaseId,
        result: {
          ...providerResult({ stdout: stdout(run.stdin) }),
          outputTruncated: false,
        },
      })),
    });

    return message;
  };

  const evaluate = (submissionId: string) =>
    db.transaction((manager) => assessment.evaluate(manager, submissionId));

  const assess = (submissionId: string) =>
    db.transaction((manager) => assessment.assess(manager, submissionId));

  const loseSecondRun = async (submissionId: string) => {
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId });
    const message = bus
      .on(QUEUES.JOBS)
      .find(
        (entry) => entry.jobId === job.id,
      ) as unknown as ExecutionJobMessage;
    await jobs.handleResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: [
        {
          position: 0,
          testCaseId: message.runs[0].testCaseId,
          result: {
            ...providerResult({ stdout: 'cba\n' }),
            outputTruncated: false,
          },
        },
      ],
    });

    return { job, message };
  };

  beforeAll(async () => {
    db = await latestDataSource();
    ids.module = await seedModule(db);
    ids.python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000)`,
    );
    ids.c = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit)
       VALUES ('C', 'container', 'judge0', 'c', '50', 'batch', 2000, 10000, 256, 1000)`,
    );

    ids.output = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Reverse', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    for (const [position, input, expected, hidden] of [
      [0, 'abc', 'cba', false],
      [1, 'hello', 'olleh', true],
    ] as const) {
      await insert(
        `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position, is_hidden)
         VALUES ($1, $2, 'output', $3, $4, $5, $6)`,
        [ids.output, input, input, expected, position, hidden],
      );
    }

    ids.function = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Add', 'function', '{"mode": "structural", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, invocation, expected_result)
       VALUES ($1, 'Adds', 'unit', '{"functionName": "add", "arguments": [2, 3]}', '{"value": 5}')`,
      [ids.function],
    );

    ids.empty = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Empty', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
  });

  beforeEach(() => {
    bus = new InMemoryMessageBus();
    submissions = submissionsService(db, bus);
    jobs = executionJobsService(db, bus);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('evaluates an executed submission against its test cases', async () => {
    const exerciseId = await exercise(ids.output, ids.python);
    const { id } = await submit(exerciseId, 'main.py', 'print(input()[::-1])');
    await execute(id, (stdin) => (stdin === 'abc' ? 'cba\n' : 'wrong\n'));

    const evaluation = await evaluate(id);

    expect(evaluation).toMatchObject({
      status: 'evaluated',
      totalTests: 2,
      passedTests: 1,
      failedTests: 1,
    });
    expect(
      evaluation!.outcomes.map((outcome) => [
        outcome.status,
        outcome.failureReason,
        outcome.isHidden,
      ]),
    ).toEqual([
      [TestCaseResultStatus.PASSED, null, false],
      [TestCaseResultStatus.FAILED, TestFailureReason.WRONG_ANSWER, true],
    ]);
  });

  it('runs function tests through the harness and checks the returned value', async () => {
    const exerciseId = await exercise(ids.function, ids.python);
    const { id } = await submit(
      exerciseId,
      'main.py',
      'def add(a, b):\n    return a + b',
    );

    const message = await execute(id, () => `${RESULT_MARKER}5\n`);

    expect(message.settings.entryPoint).toBe(PYTHON_HARNESS_FILE);
    expect(message.files).toEqual([
      { path: 'main.py', content: 'def add(a, b):\n    return a + b' },
      {
        path: PYTHON_HARNESS_FILE,
        content: expect.stringContaining('__sixcode_call("main.py", "main")'),
      },
    ]);
    expect(message.stopOnFailure).toBe(false);
    expect(message.runs).toEqual([
      expect.objectContaining({
        stdin: '{"function":"add","arguments":[2,3]}',
      }),
    ]);
    await expect(evaluate(id)).resolves.toMatchObject({
      status: 'evaluated',
      passedTests: 1,
    });
  });

  it('refuses a function exercise in a language the harness cannot call', async () => {
    const exerciseId = await exercise(ids.function, ids.c);

    const error = await submit(
      exerciseId,
      'main.c',
      'int add(int a, int b);',
    ).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).getResponse()).toMatchObject({
      message: ['Function assessments support Python and JavaScript, not c'],
    });
  });

  it('refuses an automatically assessed exercise without test cases', async () => {
    const exerciseId = await exercise(ids.empty, ids.python);

    await expect(submit(exerciseId, 'main.py', 'print(1)')).rejects.toThrow(
      new BadRequestException(['This exercise has no test cases yet']),
    );
  });

  it('has nothing to evaluate without an assessment profile', async () => {
    const exerciseId = await exercise(null, ids.python);
    const { id } = await submit(exerciseId, 'main.py', 'print(1)');

    await expect(evaluate(id)).resolves.toBeNull();
  });

  it('reports an infrastructure error for a run the platform lost', async () => {
    const exerciseId = await exercise(ids.output, ids.python);
    const { id } = await submit(exerciseId, 'main.py', 'print(input()[::-1])');
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId: id });
    await jobs.handleResult({
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'worker',
      type: 'completed',
      finishedAt: new Date().toISOString(),
      runs: [
        {
          position: 0,
          testCaseId: (bus.on(QUEUES.JOBS)[0] as unknown as ExecutionJobMessage)
            .runs[0].testCaseId,
          result: {
            ...providerResult({
              status: ExecutionRunStatus.COMPLETED,
              stdout: 'cba\n',
            }),
            outputTruncated: false,
          },
        },
      ],
    });

    await expect(evaluate(id)).resolves.toMatchObject({
      status: 'error',
      passedTests: 1,
      erroredTests: 1,
    });
  });

  describe('grading', () => {
    it('stores the grade with the result of every test case', async () => {
      const exerciseId = await exercise(ids.output, ids.python);
      const { id } = await submit(
        exerciseId,
        'main.py',
        'print(input()[::-1])',
      );
      await execute(id, (stdin) => (stdin === 'abc' ? 'cba\n' : 'wrong\n'));

      const result = await assess(id);

      expect(result).toMatchObject({
        submissionId: id,
        status: AssessmentStatus.COMPLETED,
        gradingStrategy: GradingStrategy.PARTIAL,
        maxScore: 100,
        score: 50,
        percentage: 50,
        passed: false,
        totalTests: 2,
        passedTests: 1,
        failedTests: 1,
        failureReason: null,
      });
      expect(result!.completedAt).toBeInstanceOf(Date);

      const stored = await db.getRepository(TestCaseResultEntity).find({
        where: { assessmentResultId: result!.id },
        order: { position: 'ASC' },
      });
      expect(
        stored.map((test) => ({
          status: test.status,
          failureReason: test.failureReason,
          marksAwarded: test.marksAwarded,
          maxMarks: test.maxMarks,
          isHidden: test.isHidden,
          actualResult: test.actualResult,
        })),
      ).toEqual([
        {
          status: TestCaseResultStatus.PASSED,
          failureReason: null,
          marksAwarded: 50,
          maxMarks: 50,
          isHidden: false,
          actualResult: { output: 'cba\n' },
        },
        {
          status: TestCaseResultStatus.FAILED,
          failureReason: TestFailureReason.WRONG_ANSWER,
          marksAwarded: 0,
          maxMarks: 50,
          isHidden: true,
          actualResult: { output: 'wrong\n' },
        },
      ]);
      expect(stored[0].execution).toMatchObject({ exitCode: 0 });
    });

    it('grades a submission only once', async () => {
      const exerciseId = await exercise(ids.output, ids.python);
      const { id } = await submit(
        exerciseId,
        'main.py',
        'print(input()[::-1])',
      );
      await execute(id, (stdin) => `${[...stdin!].reverse().join('')}\n`);

      const [first, second] = await Promise.all([assess(id), assess(id)]);
      const third = await assess(id);

      expect(second!.id).toBe(first!.id);
      expect(third).toMatchObject({ id: first!.id, score: 100, passed: true });
      expect(third!.testCaseResults).toHaveLength(2);
      await expect(
        db.getRepository(AssessmentResultEntity).countBy({ submissionId: id }),
      ).resolves.toBe(1);
    });

    it('leaves an infrastructure failure ungraded and grades it again later', async () => {
      const exerciseId = await exercise(ids.output, ids.python);
      const { id } = await submit(
        exerciseId,
        'main.py',
        'print(input()[::-1])',
      );
      const { job, message } = await loseSecondRun(id);

      const failed = await assess(id);

      expect(failed).toMatchObject({
        status: AssessmentStatus.ERROR,
        failureReason: AssessmentFailureReason.INFRASTRUCTURE_ERROR,
        score: null,
        percentage: null,
        passed: null,
        erroredTests: 1,
      });
      await expect(
        db
          .getRepository(TestCaseResultEntity)
          .findBy({ assessmentResultId: failed!.id }),
      ).resolves.toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            status: TestCaseResultStatus.ERROR,
            marksAwarded: 0,
          }),
        ]),
      );

      await db.getRepository(ExecutionRunEntity).insert({
        executionJobId: job.id,
        testCaseId: message.runs[1].testCaseId,
        position: 1,
        status: ExecutionRunStatus.COMPLETED,
        stdout: 'olleh\n',
        exitCode: 0,
      });
      const graded = await assess(id);

      expect(graded).toMatchObject({
        status: AssessmentStatus.COMPLETED,
        score: 100,
      });
      expect(graded!.id).not.toBe(failed!.id);
    });

    it('has nothing to grade without an assessment profile', async () => {
      const exerciseId = await exercise(null, ids.python);
      const { id } = await submit(exerciseId, 'main.py', 'print(1)');

      await expect(assess(id)).resolves.toBeNull();
    });
  });

  describe('feedback', () => {
    it('shows learners the assessment summary of their submission', async () => {
      const profile = await insert(
        `INSERT INTO assessment_profiles (name, assessment_type, comparison, feedback_visibility)
         VALUES ('Detailed', 'output_match', '{"mode": "trimmed", "caseSensitive": true}', 'detailed')`,
      );
      for (const [position, input, expected, hidden] of [
        [0, 'abc', 'cba', false],
        [1, 'hidden-in', 'hidden-out', true],
      ] as const) {
        await insert(
          `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position, is_hidden)
           VALUES ($1, $2, 'output', $3, $4, $5, $6)`,
          [profile, `Test ${position}`, input, expected, position, hidden],
        );
      }
      const exerciseId = await exercise(profile, ids.python);
      const { id } = await submit(
        exerciseId,
        'main.py',
        'print(input()[::-1])',
      );
      const learner = `learner-${learners}`;

      await expect(submissions.findOne(learner, id)).resolves.toMatchObject({
        assessment: null,
      });

      await execute(id, (stdin) => `${[...stdin!].reverse().join('')}\n`);
      await assess(id);
      const { assessment: summary } = await submissions.findOne(learner, id);

      expect(summary).toMatchObject({
        status: AssessmentStatus.COMPLETED,
        visibility: 'detailed',
        score: 50,
        maxScore: 100,
        passed: false,
        tests: { total: 2, passed: 1, failed: 1 },
      });
      expect(summary!.testCases).toEqual([
        expect.objectContaining({
          title: 'Test 0',
          input: 'abc',
          expected: 'cba',
          actual: { output: 'cba\n' },
        }),
        {
          position: 1,
          title: null,
          isHidden: true,
          status: TestCaseResultStatus.FAILED,
          failureReason: TestFailureReason.WRONG_ANSWER,
          marksAwarded: 0,
          maxMarks: 50,
          message: 'The result does not match the expected result',
        },
      ]);
      expect(JSON.stringify(summary)).not.toContain('hidden-');
    });
  });
});
