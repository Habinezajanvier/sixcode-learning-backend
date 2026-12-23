import {
  CompilationStatus,
  ExecutionProvider,
} from '@/common/constants.common';
import type {
  ExecutionHandle,
  ExecutionLimits,
  ExecutionProviderAdapter,
  ExecutionRequest,
  ProviderExecutionResult,
} from '../execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '../execution-provider.error';
import { executionState, JUDGE0_STATUS, runStatus } from './judge0-status';
import {
  judge0LanguageId,
  judge0LimitProblems,
  toJudge0Submission,
} from './judge0-request';
import type { Judge0Client } from './judge0.client';
import type {
  Judge0ConfigInfo,
  Judge0Language,
  Judge0Submission,
} from './judge0.types';

const { JUDGE0 } = ExecutionProvider;
const RESULT_FIELDS =
  'token,status,language_id,stdout,stderr,compile_output,message,exit_code,time,memory';

export class Judge0Adapter implements ExecutionProviderAdapter {
  readonly name = JUDGE0;
  readonly discard?: (handle: ExecutionHandle) => Promise<void>;
  private readonly languages = new Map<
    number,
    { language: Judge0Language; expiresAt: number }
  >();
  private config?: { info: Judge0ConfigInfo; expiresAt: number };

  constructor(
    private readonly client: Judge0Client,
    private readonly languageCacheMs: number,
    private readonly now: () => number = Date.now,
  ) {
    if (client.canDelete) this.discard = (handle) => this.delete(handle);
  }

  async submit(request: ExecutionRequest): Promise<ExecutionHandle> {
    const language = await this.language(
      judge0LanguageId(request.settings.providerLanguageKey),
    );

    if (language.is_archived) {
      throw new ExecutionProviderError(
        JUDGE0,
        ProviderErrorKind.UNSUPPORTED,
        `Judge0 language ${language.id} is archived`,
      );
    }

    const problems = await this.checkLimits(request.settings);
    if (problems.length) {
      throw new ExecutionProviderError(
        JUDGE0,
        ProviderErrorKind.REJECTED,
        `Judge0 cannot run with these limits: ${problems.join('; ')}`,
        { problems },
      );
    }

    const created = await this.client.post<Judge0Submission>(
      '/submissions?base64_encoded=true&wait=false',
      toJudge0Submission(request),
    );

    if (typeof created.token !== 'string' || !created.token) {
      throw invalid('Judge0 did not return a submission token');
    }

    return { provider: JUDGE0, reference: created.token };
  }

  async checkLimits(limits: ExecutionLimits) {
    return judge0LimitProblems(limits, await this.configInfo());
  }

  async status(handle: ExecutionHandle) {
    const submission = await this.fetch(handle, 'status');

    return executionState(statusId(submission));
  }

  async result(
    handle: ExecutionHandle,
  ): Promise<ProviderExecutionResult | null> {
    const submission = await this.fetch(handle, RESULT_FIELDS);
    const id = statusId(submission);

    if (id === JUDGE0_STATUS.IN_QUEUE || id === JUDGE0_STATUS.PROCESSING) {
      return null;
    }

    const status = runStatus(id);
    if (!status) {
      throw new ExecutionProviderError(
        JUDGE0,
        id === JUDGE0_STATUS.INTERNAL_ERROR
          ? ProviderErrorKind.ENGINE_FAILURE
          : ProviderErrorKind.UNSUPPORTED,
        `Judge0 could not run the submission (${submission.status!.description})`,
        { reference: handle.reference, message: decode(submission.message) },
      );
    }

    return {
      status,
      compilation: await this.compilation(id, submission.language_id),
      stdout: decode(submission.stdout),
      stderr: decode(submission.stderr),
      compileOutput: decode(submission.compile_output),
      exitCode: submission.exit_code ?? null,
      timeMs: seconds(submission.time),
      memoryKb: submission.memory ?? null,
      providerReference: handle.reference,
      error: submission.message
        ? { code: `judge0_status_${id}`, message: decode(submission.message)! }
        : null,
    };
  }

  private async delete(handle: ExecutionHandle) {
    await this.client
      .delete(
        `/submissions/${encodeURIComponent(handle.reference)}?fields=token`,
      )
      .catch((error: unknown) => {
        if (
          error instanceof ExecutionProviderError &&
          error.kind === ProviderErrorKind.NOT_FOUND
        ) {
          return;
        }
        throw error;
      });
  }

  private fetch(handle: ExecutionHandle, fields: string) {
    return this.client.get<Judge0Submission>(
      `/submissions/${encodeURIComponent(handle.reference)}?base64_encoded=true&fields=${fields}`,
    );
  }

  private async compilation(statusIdValue: number, languageId?: number) {
    if (statusIdValue === JUDGE0_STATUS.COMPILATION_ERROR) {
      return CompilationStatus.FAILED;
    }
    if (!languageId) return CompilationStatus.NOT_REQUIRED;

    const language = await this.language(languageId);

    return language.compile_cmd
      ? CompilationStatus.SUCCEEDED
      : CompilationStatus.NOT_REQUIRED;
  }

  private async configInfo() {
    if (this.config && this.config.expiresAt > this.now()) {
      return this.config.info;
    }

    const info = await this.client.get<Judge0ConfigInfo>('/config_info');
    if (
      typeof info?.max_cpu_time_limit !== 'number' ||
      typeof info.max_wall_time_limit !== 'number' ||
      typeof info.max_memory_limit !== 'number'
    ) {
      throw invalid('Judge0 returned its configuration without limits');
    }

    this.config = { info, expiresAt: this.now() + this.languageCacheMs };

    return info;
  }

  private async language(id: number) {
    const cached = this.languages.get(id);
    if (cached && cached.expiresAt > this.now()) return cached.language;

    const language = await this.client
      .get<Judge0Language>(`/languages/${id}`)
      .catch((error: unknown) => {
        if (
          error instanceof ExecutionProviderError &&
          error.kind === ProviderErrorKind.NOT_FOUND
        ) {
          throw new ExecutionProviderError(
            JUDGE0,
            ProviderErrorKind.UNSUPPORTED,
            `Judge0 has no language ${id}`,
          );
        }
        throw error;
      });

    this.languages.set(id, {
      language,
      expiresAt: this.now() + this.languageCacheMs,
    });

    return language;
  }
}

function statusId(submission: Judge0Submission) {
  const id = submission.status?.id;

  if (typeof id !== 'number') {
    throw invalid('Judge0 returned a submission without a status');
  }

  return id;
}

function decode(value: string | null | undefined) {
  return value == null ? null : Buffer.from(value, 'base64').toString('utf8');
}

function seconds(value: string | null | undefined) {
  if (value == null) return null;

  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 1000) : null;
}

function invalid(message: string) {
  return new ExecutionProviderError(
    JUDGE0,
    ProviderErrorKind.INVALID_RESPONSE,
    message,
  );
}
