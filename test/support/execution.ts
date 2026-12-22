import {
  CompilationStatus,
  ExecutionMode,
  ExecutionProvider,
  ExecutionRunStatus,
  ExecutionState,
  NetworkAccess,
  RuntimeType,
} from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type {
  ExecutionHandle,
  ExecutionProviderAdapter,
  ExecutionRequest,
  ProviderExecutionResult,
} from '@/modules/execution/execution-provider';

export function executionSettings(
  overrides: Partial<ExecutionSettings> = {},
): ExecutionSettings {
  return {
    executionProfileId: 'profile',
    provider: ExecutionProvider.JUDGE0,
    runtimeType: RuntimeType.CONTAINER,
    language: 'python',
    languageVersion: '3.12',
    providerLanguageKey: '71',
    executionMode: ExecutionMode.BATCH,
    entryPoint: 'main.py',
    compileCommand: null,
    runCommand: null,
    timeLimit: 2000,
    timeout: 10000,
    memoryLimit: 256,
    cpuLimit: 1000,
    maxOutputSize: 1024,
    maxSourceSize: 4096,
    environment: {},
    networkAccess: NetworkAccess.DISABLED,
    sandbox: {},
    maxRetries: 2,
    configuration: {},
    ...overrides,
  };
}

export function providerResult(
  overrides: Partial<ProviderExecutionResult> = {},
): ProviderExecutionResult {
  return {
    status: ExecutionRunStatus.COMPLETED,
    compilation: CompilationStatus.NOT_REQUIRED,
    stdout: 'hi\n',
    stderr: null,
    compileOutput: null,
    exitCode: 0,
    timeMs: 12,
    memoryKb: 3200,
    providerReference: 'token-1',
    error: null,
    ...overrides,
  };
}

export class FakeExecutionProvider implements ExecutionProviderAdapter {
  readonly name: ExecutionProvider;
  readonly submitted: ExecutionRequest[] = [];
  readonly cancelled: string[] = [];
  private polls = 0;

  constructor(
    private readonly script: {
      pollsUntilFinished?: number;
      result?: ProviderExecutionResult | null;
      cancellable?: boolean;
      name?: ExecutionProvider;
    } = {},
  ) {
    this.name = script.name ?? ExecutionProvider.JUDGE0;
    if (script.cancellable === false) this.cancel = undefined;
  }

  submit(request: ExecutionRequest): Promise<ExecutionHandle> {
    this.submitted.push(request);

    return Promise.resolve({
      provider: this.name,
      reference: `run-${this.submitted.length}`,
    });
  }

  status(): Promise<ExecutionState> {
    this.polls += 1;
    const finished = this.polls > (this.script.pollsUntilFinished ?? 0);

    return Promise.resolve(
      finished ? ExecutionState.FINISHED : ExecutionState.RUNNING,
    );
  }

  result(): Promise<ProviderExecutionResult | null> {
    return Promise.resolve(
      this.script.result === undefined ? providerResult() : this.script.result,
    );
  }

  cancel?(handle: ExecutionHandle): Promise<void> {
    this.cancelled.push(handle.reference);

    return Promise.resolve();
  }
}
