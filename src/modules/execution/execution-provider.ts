import type {
  CompilationStatus,
  ExecutionProvider,
  ExecutionRunStatus,
  ExecutionState,
} from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';

export const EXECUTION_PROVIDERS = Symbol('EXECUTION_PROVIDERS');

export interface ExecutionRequest {
  correlationId: string;
  settings: ExecutionSettings;
  files: SourceFile[];
  stdin: string | null;
}

export type ExecutionLimits = Pick<
  ExecutionSettings,
  'timeLimit' | 'timeout' | 'memoryLimit' | 'networkAccess' | 'sandbox'
>;

export interface ExecutionHandle {
  provider: ExecutionProvider;
  reference: string;
}

export interface ProviderError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface ProviderExecutionResult {
  status: ExecutionRunStatus;
  compilation: CompilationStatus;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  exitCode: number | null;
  timeMs: number | null;
  memoryKb: number | null;
  providerReference: string | null;
  error: ProviderError | null;
}

export interface ExecutionResult extends ProviderExecutionResult {
  outputTruncated: boolean;
}

export interface ExecutionProviderAdapter {
  readonly name: ExecutionProvider;
  submit(request: ExecutionRequest): Promise<ExecutionHandle>;
  status(handle: ExecutionHandle): Promise<ExecutionState>;
  result(handle: ExecutionHandle): Promise<ProviderExecutionResult | null>;
  cancel?(handle: ExecutionHandle): Promise<void>;
  discard?(handle: ExecutionHandle): Promise<void>;
  checkLimits?(limits: ExecutionLimits): Promise<string[]>;
}
