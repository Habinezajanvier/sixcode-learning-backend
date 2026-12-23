import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import {
  ExecutionJobStatus,
  ExecutionRunStatus,
  SubmissionStatus,
} from '@/common/constants.common';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import { QUEUES } from '@/modules/execution/execution-messages';
import { ExecutionProviderRegistry } from '@/modules/execution/execution-provider.registry';
import { Judge0Adapter } from '@/modules/execution/judge0/judge0.adapter';
import { Judge0Client } from '@/modules/execution/judge0/judge0.client';
import { loadJudge0Settings } from '@/modules/execution/judge0/judge0.config';
import { RabbitMqService } from '@/modules/messaging/rabbitmq.service';
import { ExecutionWorker } from '@/worker/execution-worker';
import { insert as insertRow, latestDataSource } from '../support/database';
import { seedModule } from '../support/seed';
import { executionJobsService, submissionsService } from '../support/services';

const rabbitUser = process.env.RABBITMQ_USER ?? 'sixcode';
const rabbitPass = process.env.RABBITMQ_PASS ?? 'sixcode';
const rabbitHost = process.env.RABBITMQ_HOST ?? 'localhost';
const vhost = 'sixcode-pipeline-test';
const externalWorker = process.env.PIPELINE_EXTERNAL_WORKER === '1';

const judge0 = loadJudge0Settings(
  new ConfigService({
    JUDGE0_URL: process.env.JUDGE0_URL,
    JUDGE0_AUTH_TOKEN: process.env.JUDGE0_AUTH_TOKEN ?? 'judge0-dev-token',
    JUDGE0_AUTHZ_TOKEN:
      process.env.JUDGE0_AUTHZ_TOKEN ?? 'judge0-dev-admin-token',
  }),
);

async function management(path: string, body: object) {
  const response = await fetch(`http://${rabbitHost}:15672/api/${path}`, {
    method: 'PUT',
    headers: {
      authorization: `Basic ${Buffer.from(`${rabbitUser}:${rabbitPass}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    throw new Error(`RabbitMQ management ${path}: ${response.status}`);
  }
}

async function until<T>(
  read: () => Promise<T | undefined>,
  timeoutMs = 150_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error('Timed out waiting for the pipeline');
}

async function judge0Status(token: string) {
  const response = await fetch(`${judge0.baseUrl}/submissions/${token}`, {
    headers: { [judge0.authHeader]: judge0.authToken ?? '' },
  });

  return response.status;
}

describe('execution pipeline (live RabbitMQ and Judge0)', () => {
  let db: DataSource;
  let bus: RabbitMqService;
  let exerciseId: string;

  beforeAll(async () => {
    await management(`vhosts/${vhost}`, {});
    await management(`permissions/${vhost}/${rabbitUser}`, {
      configure: '.*',
      write: '.*',
      read: '.*',
    });

    db = await latestDataSource();
    const insert = (sql: string, params: unknown[] = []) =>
      insertRow(db, sql, params);

    const moduleId = await seedModule(db);
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 5000, 15000, 500, 1000, 1)`,
    );
    const profile = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Echo', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position)
       VALUES ($1, 'Visible', 'output', 'hello', 'olleh', 0)`,
      [profile],
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, is_hidden, position)
       VALUES ($1, 'Hidden', 'output', 'secret', 'terces', true, 1)`,
      [profile],
    );
    exerciseId = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id)
       VALUES ($1, 'Reverse', 'beginner', 'published', $2)`,
      [moduleId, profile],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [exerciseId, python],
    );

    bus = new RabbitMqService({
      url: `amqp://${rabbitUser}:${rabbitPass}@${rabbitHost}:5672/${vhost}`,
      prefetch: 4,
      deliveryLimit: 5,
      publishTimeoutMs: 10_000,
      heartbeatSeconds: 30,
    });
    await bus.waitForConnect();

    const jobs = executionJobsService(db, bus);
    await bus.consume(QUEUES.RESULTS, (body) => jobs.handleResult(body));
    if (externalWorker) return;

    const worker = new ExecutionWorker(
      new ExecutionProviderRegistry([
        new Judge0Adapter(new Judge0Client(judge0), judge0.languageCacheMs),
      ]),
      bus,
      'pipeline-worker',
      { pollIntervalMs: 1000 },
    );

    await bus.consume(QUEUES.JOBS, (body) => worker.handleJob(body));
    await bus.consume(QUEUES.CLEANUP, (body) => worker.handleCleanup(body));
  });

  afterAll(async () => {
    await bus?.close();
    await db?.destroy();
  });

  it('executes a submission, stores its runs and deletes them from Judge0', async () => {
    const created = await submissionsService(db, bus).create('learner', {
      exerciseId,
      sourceSnapshot: [{ path: 'main.py', content: 'print(input()[::-1])' }],
    });

    const submission = await until(async () => {
      const current = await db
        .getRepository(SubmissionEntity)
        .findOneByOrFail({ id: created.id });
      return current.status === SubmissionStatus.QUEUED ||
        current.status === SubmissionStatus.RUNNING
        ? undefined
        : current;
    });

    expect(submission.status).toBe(SubmissionStatus.EXECUTED);
    const job = await db
      .getRepository(ExecutionJobEntity)
      .findOneByOrFail({ submissionId: created.id });
    expect(job.status).toBe(ExecutionJobStatus.SUCCEEDED);

    const runs = await db.getRepository(ExecutionRunEntity).find({
      where: { executionJobId: job.id },
      order: { stdout: 'ASC' },
    });

    expect(runs).toHaveLength(2);
    expect(runs.map((run) => [run.status, run.stdout])).toEqual([
      [ExecutionRunStatus.COMPLETED, 'olleh\n'],
      [ExecutionRunStatus.COMPLETED, 'terces\n'],
    ]);

    for (const run of runs) {
      await until(async () =>
        (await judge0Status(run.providerReference!)) === 404 ? true : undefined,
      );
    }
  });
});
