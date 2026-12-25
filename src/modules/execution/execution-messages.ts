import {
  ExecutionFailureReason,
  ExecutionProvider,
} from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';
import type { ExecutionResult } from './execution-provider';

export const MESSAGE_VERSION = 1;

export const QUEUES = {
  JOBS: 'execution.jobs',
  RESULTS: 'execution.results',
  CLEANUP: 'execution.cleanup',
} as const;

export const EXCHANGES = {
  CANCELLATIONS: 'execution.cancellations',
} as const;

export interface PlannedRun {
  position: number;
  testCaseId: string | null;
  stdin: string | null;
  timeLimit: number | null;
  memoryLimit: number | null;
}

export interface ExecutionJobMessage {
  version: typeof MESSAGE_VERSION;
  jobId: string;
  submissionId: string;
  attempt: number;
  correlationId: string;
  settings: ExecutionSettings;
  files: SourceFile[];
  runs: PlannedRun[];
  stopOnFailure?: boolean;
  timeBudgetMs?: number;
}

export interface CompletedRun {
  position: number;
  testCaseId: string | null;
  result: ExecutionResult;
}

export interface ExecutionFailure {
  reason: ExecutionFailureReason;
  retryable: boolean;
  message: string;
  details: Record<string, unknown>;
}

interface ResultBase {
  version: typeof MESSAGE_VERSION;
  jobId: string;
  attempt: number;
  correlationId: string;
  workerId: string;
}

export type ExecutionResultMessage = ResultBase &
  (
    | { type: 'started'; startedAt: string; leaseMs: number }
    | {
        type: 'completed';
        finishedAt: string;
        runs: CompletedRun[];
        timeBudgetExhausted?: boolean;
      }
    | { type: 'failed'; finishedAt: string; failure: ExecutionFailure }
  );

export interface ExecutionCleanupMessage {
  version: typeof MESSAGE_VERSION;
  provider: ExecutionProvider;
  references: string[];
}

export interface ExecutionCancellationMessage {
  version: typeof MESSAGE_VERSION;
  jobId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const POLL_ALLOWANCE_MS = 30_000;

export function runBudgetMs(settings: Pick<ExecutionSettings, 'timeout'>) {
  return settings.timeout + POLL_ALLOWANCE_MS;
}

export function jobBudgetMs(
  settings: Pick<ExecutionSettings, 'timeout'>,
  runs: number,
) {
  return Math.max(runs, 1) * runBudgetMs(settings);
}

export class InvalidMessageError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid message: ${problems.join('; ')}`);
    this.name = 'InvalidMessageError';
  }
}

type Fields = Record<string, unknown>;

function record(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function check(problems: string[], ok: boolean, problem: string) {
  if (!ok) problems.push(problem);
}

function optionalNumber(value: unknown) {
  return value === null || (Number.isInteger(value) && (value as number) > 0);
}

export function parseJobMessage(value: unknown): ExecutionJobMessage {
  const problems: string[] = [];

  if (!record(value)) throw new InvalidMessageError(['not an object']);

  check(problems, value.version === MESSAGE_VERSION, 'unsupported version');
  for (const field of ['jobId', 'submissionId', 'correlationId']) {
    check(
      problems,
      typeof value[field] === 'string' && UUID.test(value[field]),
      `${field} must be a UUID`,
    );
  }
  check(
    problems,
    Number.isInteger(value.attempt) && (value.attempt as number) > 0,
    'attempt must be a positive integer',
  );

  const settings = value.settings;
  check(problems, record(settings), 'settings must be an object');
  if (record(settings)) {
    check(
      problems,
      Object.values(ExecutionProvider).includes(
        settings.provider as ExecutionProvider,
      ),
      'settings.provider is unknown',
    );
    for (const field of [
      'timeLimit',
      'timeout',
      'memoryLimit',
      'maxOutputSize',
      'maxSourceSize',
    ]) {
      check(
        problems,
        Number.isInteger(settings[field]) && (settings[field] as number) > 0,
        `settings.${field} must be a positive integer`,
      );
    }
  }

  const files = value.files;
  check(
    problems,
    Array.isArray(files) &&
      files.every(
        (file) =>
          record(file) &&
          typeof file.path === 'string' &&
          typeof file.content === 'string',
      ),
    'files must be a list of { path, content }',
  );

  const runs = value.runs;
  check(
    problems,
    Array.isArray(runs) && runs.length > 0,
    'runs must be a non-empty list',
  );
  if (Array.isArray(runs)) {
    runs.forEach((run, index) => {
      const ok =
        record(run) &&
        Number.isInteger(run.position) &&
        (run.testCaseId === null ||
          (typeof run.testCaseId === 'string' && UUID.test(run.testCaseId))) &&
        (run.stdin === null || typeof run.stdin === 'string') &&
        optionalNumber(run.timeLimit) &&
        optionalNumber(run.memoryLimit);
      check(problems, ok, `runs[${index}] is malformed`);
    });
  }

  check(
    problems,
    value.stopOnFailure === undefined ||
      typeof value.stopOnFailure === 'boolean',
    'stopOnFailure must be a boolean',
  );
  check(
    problems,
    value.timeBudgetMs === undefined ||
      (Number.isInteger(value.timeBudgetMs) &&
        (value.timeBudgetMs as number) > 0),
    'timeBudgetMs must be a positive integer',
  );

  if (problems.length) throw new InvalidMessageError(problems);

  return value as unknown as ExecutionJobMessage;
}

export function parseResultMessage(value: unknown): ExecutionResultMessage {
  const problems: string[] = [];

  if (!record(value)) throw new InvalidMessageError(['not an object']);

  check(problems, value.version === MESSAGE_VERSION, 'unsupported version');
  for (const field of ['jobId', 'correlationId']) {
    check(
      problems,
      typeof value[field] === 'string' && UUID.test(value[field]),
      `${field} must be a UUID`,
    );
  }
  check(
    problems,
    Number.isInteger(value.attempt) && (value.attempt as number) > 0,
    'attempt must be a positive integer',
  );
  check(
    problems,
    typeof value.workerId === 'string',
    'workerId must be a string',
  );

  if (value.type === 'started') {
    check(
      problems,
      typeof value.startedAt === 'string',
      'startedAt must be a timestamp',
    );
    check(
      problems,
      Number.isInteger(value.leaseMs) && (value.leaseMs as number) > 0,
      'leaseMs must be a positive integer',
    );
  } else if (value.type === 'completed') {
    check(
      problems,
      Array.isArray(value.runs) &&
        value.runs.every(
          (run) =>
            record(run) && Number.isInteger(run.position) && record(run.result),
        ),
      'runs must be a list of results',
    );
    check(
      problems,
      value.timeBudgetExhausted === undefined ||
        typeof value.timeBudgetExhausted === 'boolean',
      'timeBudgetExhausted must be a boolean',
    );
  } else if (value.type === 'failed') {
    const failure = value.failure;
    check(
      problems,
      record(failure) &&
        Object.values(ExecutionFailureReason).includes(
          failure.reason as ExecutionFailureReason,
        ) &&
        typeof failure.retryable === 'boolean' &&
        typeof failure.message === 'string',
      'failure is malformed',
    );
  } else {
    problems.push('type is unknown');
  }

  if (problems.length) throw new InvalidMessageError(problems);

  return value as unknown as ExecutionResultMessage;
}

export function parseCleanupMessage(value: unknown): ExecutionCleanupMessage {
  if (
    !record(value) ||
    value.version !== MESSAGE_VERSION ||
    !Object.values(ExecutionProvider).includes(
      value.provider as ExecutionProvider,
    ) ||
    !Array.isArray(value.references) ||
    !value.references.every(
      (reference) => typeof reference === 'string' && reference.length > 0,
    )
  ) {
    throw new InvalidMessageError(['cleanup message is malformed']);
  }

  return value as unknown as ExecutionCleanupMessage;
}

export function parseCancellationMessage(
  value: unknown,
): ExecutionCancellationMessage {
  if (
    !record(value) ||
    value.version !== MESSAGE_VERSION ||
    typeof value.jobId !== 'string' ||
    !UUID.test(value.jobId)
  ) {
    throw new InvalidMessageError(['cancellation message is malformed']);
  }

  return value as unknown as ExecutionCancellationMessage;
}
