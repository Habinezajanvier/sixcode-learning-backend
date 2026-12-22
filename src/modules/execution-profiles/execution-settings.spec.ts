import {
  ExecutionMode,
  ExecutionProvider,
  NetworkAccess,
  RuntimeType,
} from '@/common/constants.common';
import { ExecutionProfileEntity } from '@/database/models/execution.models';
import {
  executionProfileErrors,
  resolveExecutionSettings,
} from './execution-settings';

const profile = (
  overrides: Partial<ExecutionProfileEntity> = {},
): ExecutionProfileEntity =>
  Object.assign(new ExecutionProfileEntity(), {
    id: 'profile-id',
    name: 'Python 3.12',
    runtimeType: RuntimeType.CONTAINER,
    provider: ExecutionProvider.JUDGE0,
    language: 'python',
    languageVersion: '3.12',
    providerLanguageKey: '100',
    executionMode: ExecutionMode.BATCH,
    entryPoint: 'main.py',
    compileCommand: null,
    runCommand: 'python3 main.py',
    timeLimit: 2000,
    timeout: 10000,
    memoryLimit: 256,
    cpuLimit: 1000,
    maxOutputSize: 65536,
    maxSourceSize: 262144,
    environment: { PYTHONHASHSEED: '0' },
    networkAccess: NetworkAccess.DISABLED,
    sandbox: { maxProcesses: 8, readOnlyPaths: ['/usr'] },
    maxRetries: 2,
    configuration: { flags: ['-O'] },
    ...overrides,
  });

describe('executionProfileErrors', () => {
  it('accepts a valid judge0 profile', () => {
    expect(executionProfileErrors(profile())).toEqual([]);
  });

  it('accepts a browser profile without a provider language key', () => {
    expect(
      executionProfileErrors(
        profile({
          runtimeType: RuntimeType.BROWSER,
          provider: ExecutionProvider.BROWSER,
          providerLanguageKey: null,
        }),
      ),
    ).toEqual([]);
  });

  it('rejects a browser runtime on a server provider and the reverse', () => {
    expect(
      executionProfileErrors(profile({ runtimeType: RuntimeType.BROWSER })),
    ).toContain('The browser provider must be used with the browser runtime');
    expect(
      executionProfileErrors(profile({ provider: ExecutionProvider.BROWSER })),
    ).toContain('The browser provider must be used with the browser runtime');
  });

  it('requires a provider language key for judge0', () => {
    expect(
      executionProfileErrors(profile({ providerLanguageKey: null })),
    ).toEqual(['providerLanguageKey is required for the judge0 provider']);
  });

  it('rejects a time limit above the timeout', () => {
    expect(
      executionProfileErrors(profile({ timeLimit: 5000, timeout: 4000 })),
    ).toEqual(['timeLimit must not be greater than timeout']);
  });

  it('rejects invalid environment variables', () => {
    const errors = executionProfileErrors(
      profile({
        environment: {
          '1BAD': 'x',
          'WITH-DASH': 'x',
          NUMBER: 5 as unknown as string,
          LONG: 'x'.repeat(4097),
        },
      }),
    );

    expect(errors).toEqual([
      'environment variable "1BAD" has an invalid name',
      'environment variable "WITH-DASH" has an invalid name',
      'environment variable "NUMBER" must be a string of at most 4096 characters',
      'environment variable "LONG" must be a string of at most 4096 characters',
    ]);
  });

  it('limits the number of environment variables', () => {
    const environment = Object.fromEntries(
      Array.from({ length: 51 }, (_, index) => [`VAR_${index}`, 'x']),
    );

    expect(executionProfileErrors(profile({ environment }))).toEqual([
      'environment must not have more than 50 variables',
    ]);
  });
});

describe('resolveExecutionSettings', () => {
  it('uses the profile limits when the exercise has no overrides', () => {
    const settings = resolveExecutionSettings(profile(), {
      timeLimit: null,
      memoryLimit: null,
    });

    expect(settings).toMatchObject({
      executionProfileId: 'profile-id',
      provider: ExecutionProvider.JUDGE0,
      providerLanguageKey: '100',
      timeLimit: 2000,
      timeout: 10000,
      memoryLimit: 256,
      maxRetries: 2,
    });
  });

  it('applies the exercise time and memory overrides', () => {
    const settings = resolveExecutionSettings(profile(), {
      timeLimit: 500,
      memoryLimit: 64,
    });

    expect(settings.timeLimit).toBe(500);
    expect(settings.memoryLimit).toBe(64);
    expect(settings.timeout).toBe(10000);
  });

  it('raises the timeout when the time limit override exceeds it', () => {
    const settings = resolveExecutionSettings(profile(), {
      timeLimit: 15000,
      memoryLimit: null,
    });

    expect(settings.timeLimit).toBe(15000);
    expect(settings.timeout).toBe(15000);
  });

  it('returns copies that do not share state with the profile', () => {
    const source = profile();
    const settings = resolveExecutionSettings(source, {
      timeLimit: null,
      memoryLimit: null,
    });

    settings.environment.EXTRA = '1';
    settings.sandbox.readOnlyPaths?.push('/tmp');

    expect(source.environment).toEqual({ PYTHONHASHSEED: '0' });
    expect(source.sandbox.readOnlyPaths).toEqual(['/usr']);
  });
});
