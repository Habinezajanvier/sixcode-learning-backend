import amqplib, { type Channel, type ChannelModel } from 'amqplib';
import { DataSource } from 'typeorm';

import {
  ExecutionFailureReason,
  ExecutionJobStatus,
  ExecutionProvider,
  SubmissionStatus,
} from '@/common/constants.common';
import { AssessmentResultEntity } from '@/database/models/assessment.models';
import {
  ExecutionJobEntity,
  ExecutionRunEntity,
} from '@/database/models/execution.models';
import { SubmissionEntity } from '@/database/models/submissions.models';
import {
  EXCHANGES,
  MESSAGE_VERSION,
  QUEUES,
} from '@/modules/execution/execution-messages';
import type {
  ExecutionHandle,
  ExecutionProviderAdapter,
  ExecutionRequest,
} from '@/modules/execution/execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '@/modules/execution/execution-provider.error';
import { ExecutionProviderRegistry } from '@/modules/execution/execution-provider.registry';
import {
  deadLetterQueue,
  RabbitMqService,
} from '@/modules/messaging/rabbitmq.service';
import { ExecutionWorker } from '@/worker/execution-worker';
import { insert as insertRow, latestDataSource } from './support/database';
import { FakeExecutionProvider, providerResult } from './support/execution';
import { seedModule } from './support/seed';
import {
  executionJobsService,
  submissionLifecycleService,
  submissionsService,
} from './support/services';

const rabbitUser = process.env.RABBITMQ_USER ?? 'sixcode';
const rabbitPass = process.env.RABBITMQ_PASS ?? 'sixcode';
const rabbitHost = process.env.RABBITMQ_HOST ?? 'localhost';
const vhost = 'sixcode-worker-communication-test';
const url = `amqp://${rabbitUser}:${rabbitPass}@${rabbitHost}:5672/${vhost}`;

jest.setTimeout(60_000);

async function management(method: string, path: string, body?: object) {
  const response = await fetch(`http://${rabbitHost}:15672/api/${path}`, {
    method,
    headers: {
      authorization: `Basic ${Buffer.from(`${rabbitUser}:${rabbitPass}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: body && JSON.stringify(body),
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`RabbitMQ management ${path}: ${response.status}`);
  }
}

async function until<T>(
  read: () => Promise<T | undefined> | T | undefined,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const value = await read();
    if (value !== undefined) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }

  throw new Error('Timed out waiting for the worker');
}

const connect = async (queues?: string[]) => {
  const bus = new RabbitMqService(
    {
      url,
      prefetch: 4,
      deliveryLimit: 3,
      publishTimeoutMs: 5000,
      heartbeatSeconds: 30,
    },
    queues,
  );
  await bus.waitForConnect();
  return bus;
};

class SwitchableProvider implements ExecutionProviderAdapter {
  readonly name = ExecutionProvider.JUDGE0;
  current = new FakeExecutionProvider();

  submit(request: ExecutionRequest) {
    return this.current.submit(request);
  }

  status() {
    return this.current.status();
  }

  result(handle: ExecutionHandle) {
    return this.current.result(handle);
  }

  cancel(handle: ExecutionHandle) {
    return this.current.cancel!(handle);
  }

  discard(handle: ExecutionHandle) {
    return this.current.discard!(handle);
  }
}

describe('worker communication (live RabbitMQ)', () => {
  let db: DataSource;
  let api: RabbitMqService;
  let workerBus: RabbitMqService;
  let worker: ExecutionWorker;
  let inspector: ChannelModel;
  let channel: Channel;
  const provider = new SwitchableProvider();
  const ids: Record<string, string> = {};
  let crashBeforeAck = false;
  let learners = 0;

  const submit = (exerciseId = ids.exercise) =>
    submissionsService(db, api).create(`worker-learner-${++learners}`, {
      exerciseId,
      sourceSnapshot: [{ path: 'main.py', content: 'print(input())' }],
    });

  const submission = (id: string) =>
    db.getRepository(SubmissionEntity).findOneByOrFail({ id });

  const settled = (id: string, ...statuses: SubmissionStatus[]) =>
    until(async () => {
      const current = await submission(id);
      return statuses.includes(current.status) ? current : undefined;
    });

  const jobs = (submissionId: string) =>
    db.getRepository(ExecutionJobEntity).find({
      where: { submissionId },
      order: { attempt: 'ASC' },
    });

  const results = (submissionId: string) =>
    db.getRepository(AssessmentResultEntity).countBy({ submissionId });

  beforeAll(async () => {
    await management('PUT', `vhosts/${vhost}`, {});
    await management('PUT', `permissions/${vhost}/${rabbitUser}`, {
      configure: '.*',
      write: '.*',
      read: '.*',
    });

    db = await latestDataSource();
    const insert = (sql: string, params: unknown[] = []) =>
      insertRow(db, sql, params);
    const moduleId = await seedModule(db);
    const python = await insert(
      `INSERT INTO execution_profiles (name, runtime_type, provider, language, provider_language_key, execution_mode, entry_point, time_limit, timeout, memory_limit, cpu_limit, max_retries)
       VALUES ('Python', 'container', 'judge0', 'python', '71', 'batch', 'main.py', 2000, 10000, 256, 1000, 1)`,
    );
    const profile = await insert(
      `INSERT INTO assessment_profiles (name, assessment_type, comparison)
       VALUES ('Greeting', 'output_match', '{"mode": "trimmed", "caseSensitive": true}')`,
    );
    await insert(
      `INSERT INTO test_cases (assessment_profile_id, title, test_type, input, expected_output, position)
       VALUES ($1, 'Greets', 'output', 'x', 'hi', 0)`,
      [profile],
    );
    ids.exercise = await insert(
      `INSERT INTO exercises (module_id, title, difficulty, status, assessment_profile_id)
       VALUES ($1, 'Greet', 'beginner', 'published', $2)`,
      [moduleId, profile],
    );
    await insert(
      `INSERT INTO exercise_languages (exercise_id, execution_profile_id, is_default) VALUES ($1, $2, true)`,
      [ids.exercise, python],
    );

    api = await connect();
    workerBus = await connect();
    const lifecycle = submissionLifecycleService(db, api);
    await api.consume(QUEUES.RESULTS, (body) =>
      lifecycle.handleExecutionResult(body),
    );

    worker = new ExecutionWorker(
      new ExecutionProviderRegistry([provider]),
      workerBus,
      'worker-communication',
      { pollIntervalMs: 10 },
    );
    await workerBus.subscribe(EXCHANGES.CANCELLATIONS, (body) =>
      worker.handleCancellation(body),
    );
    await workerBus.consume(QUEUES.JOBS, async (body) => {
      await worker.handleJob(body);
      if (crashBeforeAck) {
        crashBeforeAck = false;
        throw new Error('The worker crashed before acknowledging the job');
      }
    });
    await workerBus.consume(QUEUES.CLEANUP, (body) =>
      worker.handleCleanup(body),
    );

    inspector = await amqplib.connect(url);
    channel = await inspector.createChannel();
  });

  beforeEach(async () => {
    provider.current = new FakeExecutionProvider();
    crashBeforeAck = false;
    await channel.purgeQueue(deadLetterQueue(QUEUES.RESULTS));
    await channel.purgeQueue(deadLetterQueue(QUEUES.JOBS));
  });

  afterAll(async () => {
    await channel?.close();
    await inspector?.close();
    await workerBus?.close();
    await api?.close();
    await db?.destroy();
    await management('DELETE', `vhosts/${vhost}`);
  });

  it('runs a submission on the worker and grades its result', async () => {
    const created = await submit();

    const graded = await settled(created.id, SubmissionStatus.ACCEPTED);

    expect(graded).toMatchObject({ score: 100, passed: true });
    const [job] = await jobs(created.id);
    expect(job).toMatchObject({
      status: ExecutionJobStatus.SUCCEEDED,
      attempt: 1,
    });
    expect(job.startedAt).toBeInstanceOf(Date);
    await expect(
      db.getRepository(ExecutionRunEntity).countBy({ executionJobId: job.id }),
    ).resolves.toBe(1);
    expect(provider.current.submitted).toEqual([
      expect.objectContaining({ correlationId: job.correlationId, stdin: 'x' }),
    ]);
  });

  it('asks the worker to discard provider records once results are saved', async () => {
    const created = await submit();
    await settled(created.id, SubmissionStatus.ACCEPTED);

    await until(() => (provider.current.discarded.length ? true : undefined));
    expect(provider.current.discarded).toEqual(['run-1']);
  });

  it('grades a wrong answer as rejected', async () => {
    provider.current = new FakeExecutionProvider({
      result: providerResult({ stdout: 'bye\n' }),
    });
    const created = await submit();

    await expect(
      settled(created.id, SubmissionStatus.REJECTED),
    ).resolves.toMatchObject({ score: 0, passed: false });
  });

  it('retries an execution the provider could not run, then grades it', async () => {
    let calls = 0;
    provider.current = new FakeExecutionProvider({
      failOnSubmit: () =>
        calls++ === 0
          ? new ExecutionProviderError(
              ExecutionProvider.JUDGE0,
              ProviderErrorKind.UNAVAILABLE,
              'Judge0 is down',
            )
          : null,
    });
    const created = await submit();

    await until(async () =>
      (await jobs(created.id)).length === 2 ? true : undefined,
    );
    const [failed, retry] = await jobs(created.id);
    expect(failed.status).toBe(ExecutionJobStatus.FAILED);
    expect(retry.availableAt.getTime()).toBeGreaterThan(Date.now());
    expect((await submission(created.id)).status).toBe(SubmissionStatus.QUEUED);

    await executionJobsService(db, api).sweep(new Date(Date.now() + 60_000));

    await expect(
      settled(created.id, SubmissionStatus.ACCEPTED),
    ).resolves.toMatchObject({ passed: true });
    expect((await jobs(created.id)).map((job) => job.status)).toEqual([
      ExecutionJobStatus.FAILED,
      ExecutionJobStatus.SUCCEEDED,
    ]);
  });

  it('fails a program the provider refuses without counting it as wrong', async () => {
    provider.current = new FakeExecutionProvider({
      failOnSubmit: () =>
        new ExecutionProviderError(
          ExecutionProvider.JUDGE0,
          ProviderErrorKind.UNSUPPORTED,
          'Judge0 has no language 71',
        ),
    });
    const created = await submit();

    const failed = await settled(created.id, SubmissionStatus.FAILED);

    expect(failed).toMatchObject({ score: null, passed: null });
    expect(await jobs(created.id)).toHaveLength(1);
  });

  it('stops a running job on the worker when the learner cancels', async () => {
    provider.current = new FakeExecutionProvider({ pollsUntilFinished: 5000 });
    const created = await submit();
    await settled(created.id, SubmissionStatus.RUNNING);

    await submissionsService(db, api).cancel(
      `worker-learner-${learners}`,
      created.id,
    );

    await until(() => (provider.current.cancelled.length ? true : undefined));
    expect(provider.current.cancelled).toEqual(['run-1']);
    expect((await submission(created.id)).status).toBe(
      SubmissionStatus.CANCELLED,
    );
    const [job] = await jobs(created.id);
    expect(job.status).toBe(ExecutionJobStatus.CANCELLED);
  });

  it('grades once when a worker crash makes the broker redeliver the job', async () => {
    crashBeforeAck = true;
    const created = await submit();

    await settled(created.id, SubmissionStatus.ACCEPTED);
    await until(() =>
      provider.current.submitted.length === 2 ? true : undefined,
    );
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(await results(created.id)).toBe(1);
    const [job] = await jobs(created.id);
    expect(job.status).toBe(ExecutionJobStatus.SUCCEEDED);
    await expect(
      db.getRepository(ExecutionRunEntity).countBy({ executionJobId: job.id }),
    ).resolves.toBe(1);
  });

  it('ignores a duplicate or stale result delivered by the broker', async () => {
    const created = await submit();
    await settled(created.id, SubmissionStatus.ACCEPTED);
    const [job] = await jobs(created.id);
    const duplicate = {
      version: MESSAGE_VERSION,
      jobId: job.id,
      attempt: job.attempt,
      correlationId: job.correlationId,
      workerId: 'impostor',
      type: 'failed',
      finishedAt: new Date().toISOString(),
      failure: {
        reason: ExecutionFailureReason.PROVIDER_ERROR,
        retryable: true,
        message: 'late',
        details: {},
      },
    };

    for (const message of [
      duplicate,
      { ...duplicate, attempt: job.attempt + 1 },
    ]) {
      channel.sendToQueue(
        QUEUES.RESULTS,
        Buffer.from(JSON.stringify(message)),
        { persistent: true, contentType: 'application/json' },
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 500));

    expect(await submission(created.id)).toMatchObject({
      status: SubmissionStatus.ACCEPTED,
    });
    expect(await jobs(created.id)).toHaveLength(1);
    expect(await results(created.id)).toBe(1);
    expect(
      await channel.checkQueue(deadLetterQueue(QUEUES.RESULTS)),
    ).toMatchObject({ messageCount: 0 });
  });

  it('dead-letters a malformed result and keeps consuming', async () => {
    channel.sendToQueue(
      QUEUES.RESULTS,
      Buffer.from(JSON.stringify({ version: MESSAGE_VERSION, jobId: 'nope' })),
      { persistent: true, contentType: 'application/json' },
    );

    const dead = await until(
      async () =>
        (await channel.get(deadLetterQueue(QUEUES.RESULTS), { noAck: true })) ||
        undefined,
    );
    expect(JSON.parse(dead.content.toString())).toMatchObject({
      jobId: 'nope',
    });

    const created = await submit();
    await expect(
      settled(created.id, SubmissionStatus.ACCEPTED),
    ).resolves.toBeDefined();
  });

  it('dead-letters a malformed job without stopping the worker', async () => {
    channel.sendToQueue(
      QUEUES.JOBS,
      Buffer.from(JSON.stringify({ hello: 'worker' })),
      { persistent: true, contentType: 'application/json' },
    );

    const dead = await until(
      async () =>
        (await channel.get(deadLetterQueue(QUEUES.JOBS), { noAck: true })) ||
        undefined,
    );
    expect(JSON.parse(dead.content.toString())).toEqual({ hello: 'worker' });

    const created = await submit();
    await expect(
      settled(created.id, SubmissionStatus.ACCEPTED),
    ).resolves.toBeDefined();
  });

  it('grades many submissions running at the same time', async () => {
    const created = await Promise.all(
      Array.from({ length: 8 }, () => submit()),
    );

    const graded = await Promise.all(
      created.map(({ id }) => settled(id, SubmissionStatus.ACCEPTED)),
    );

    expect(graded.every((entry) => entry.passed)).toBe(true);
    expect(provider.current.submitted).toHaveLength(8);
  });
});
