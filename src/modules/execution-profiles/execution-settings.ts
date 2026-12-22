import {
  ExecutionMode,
  ExecutionProvider,
  NetworkAccess,
  RuntimeType,
} from '@/common/constants.common';
import {
  ExecutionProfileEntity,
  ExecutionSandbox,
} from '@/database/models/execution.models';
import { ExerciseEntity } from '@/database/models/exercises.models';

const ENVIRONMENT_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_ENVIRONMENT_ENTRIES = 50;
const MAX_ENVIRONMENT_VALUE_LENGTH = 4096;

export interface ExecutionSettings {
  executionProfileId: string;
  provider: ExecutionProvider;
  runtimeType: RuntimeType;
  language: string;
  languageVersion: string | null;
  providerLanguageKey: string | null;
  executionMode: ExecutionMode;
  entryPoint: string | null;
  compileCommand: string | null;
  runCommand: string | null;
  timeLimit: number;
  timeout: number;
  memoryLimit: number;
  cpuLimit: number;
  maxOutputSize: number;
  maxSourceSize: number;
  environment: Record<string, string>;
  networkAccess: NetworkAccess;
  sandbox: ExecutionSandbox;
  maxRetries: number;
  configuration: Record<string, unknown>;
}

export type ExecutionLimitOverrides = Pick<
  ExerciseEntity,
  'timeLimit' | 'memoryLimit'
>;

export function executionProfileErrors(
  profile: ExecutionProfileEntity,
): string[] {
  const errors: string[] = [];
  const isBrowserRuntime = profile.runtimeType === RuntimeType.BROWSER;
  const isBrowserProvider = profile.provider === ExecutionProvider.BROWSER;

  if (isBrowserRuntime !== isBrowserProvider) {
    errors.push('The browser provider must be used with the browser runtime');
  }
  if (
    profile.provider === ExecutionProvider.JUDGE0 &&
    !profile.providerLanguageKey
  ) {
    errors.push('providerLanguageKey is required for the judge0 provider');
  }
  if (profile.timeLimit > profile.timeout) {
    errors.push('timeLimit must not be greater than timeout');
  }

  return [...errors, ...environmentErrors(profile.environment ?? {})];
}

function environmentErrors(environment: Record<string, unknown>): string[] {
  const entries = Object.entries(environment);
  const errors: string[] = [];

  if (entries.length > MAX_ENVIRONMENT_ENTRIES) {
    errors.push(
      `environment must not have more than ${MAX_ENVIRONMENT_ENTRIES} variables`,
    );
  }

  for (const [key, value] of entries) {
    if (!ENVIRONMENT_KEY.test(key)) {
      errors.push(`environment variable "${key}" has an invalid name`);
    }
    if (
      typeof value !== 'string' ||
      value.length > MAX_ENVIRONMENT_VALUE_LENGTH
    ) {
      errors.push(
        `environment variable "${key}" must be a string of at most ${MAX_ENVIRONMENT_VALUE_LENGTH} characters`,
      );
    }
  }

  return errors;
}

export function resolveExecutionSettings(
  profile: ExecutionProfileEntity,
  overrides: ExecutionLimitOverrides,
): ExecutionSettings {
  const timeLimit = overrides.timeLimit ?? profile.timeLimit;

  return {
    executionProfileId: profile.id,
    provider: profile.provider,
    runtimeType: profile.runtimeType,
    language: profile.language,
    languageVersion: profile.languageVersion,
    providerLanguageKey: profile.providerLanguageKey,
    executionMode: profile.executionMode,
    entryPoint: profile.entryPoint,
    compileCommand: profile.compileCommand,
    runCommand: profile.runCommand,
    timeLimit,
    timeout: Math.max(profile.timeout, timeLimit),
    memoryLimit: overrides.memoryLimit ?? profile.memoryLimit,
    cpuLimit: profile.cpuLimit,
    maxOutputSize: profile.maxOutputSize,
    maxSourceSize: profile.maxSourceSize,
    environment: structuredClone(profile.environment),
    networkAccess: profile.networkAccess,
    sandbox: structuredClone(profile.sandbox),
    maxRetries: profile.maxRetries,
    configuration: structuredClone(profile.configuration),
  };
}
