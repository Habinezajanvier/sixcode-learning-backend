import { execFileSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { NetworkAccess } from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';
import { executionSettings } from '../../../../test/support/execution';
import { ProviderErrorKind } from '../execution-provider.error';
import { judge0LimitProblems, toJudge0Submission } from './judge0-request';
import type { Judge0ConfigInfo } from './judge0.types';

const main = { path: 'main.py', content: 'import util\nprint(input())' };
const util = { path: 'lib/util.py', content: 'X = 1' };

function submission(
  settings: Partial<ExecutionSettings> = {},
  files: SourceFile[] = [main],
  stdin: string | null = null,
) {
  return toJudge0Submission({
    correlationId: 'job-1',
    settings: executionSettings(settings),
    files,
    stdin,
  });
}

const decode = (value?: string) =>
  Buffer.from(value ?? '', 'base64').toString('utf8');

describe('toJudge0Submission', () => {
  let dir: string;

  const unzip = (archive: string | undefined, ...args: string[]) => {
    const file = join(dir, `${Math.random()}.zip`);
    writeFileSync(file, Buffer.from(archive ?? '', 'base64'));
    return execFileSync('unzip', [...args, file], { encoding: 'utf8' });
  };
  const entries = (archive?: string) =>
    unzip(archive, '-Z1').trim().split('\n');
  const read = (archive: string | undefined, path: string) => {
    const file = join(dir, `${Math.random()}.zip`);
    writeFileSync(file, Buffer.from(archive ?? '', 'base64'));
    return execFileSync('unzip', ['-p', file, path], { encoding: 'utf8' });
  };

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'judge0-spec-'));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('sends a single file with the limits in Judge0 units', () => {
    const body = submission(
      { timeLimit: 1500, timeout: 8000, memoryLimit: 128 },
      [main],
      'hi',
    );

    expect(body).toEqual({
      language_id: 71,
      source_code: Buffer.from(main.content).toString('base64'),
      stdin: Buffer.from('hi').toString('base64'),
      cpu_time_limit: 1.5,
      wall_time_limit: 8,
      memory_limit: 131072,
      enable_network: false,
      redirect_stderr_to_stdout: false,
    });
  });

  it('passes compiler options, arguments, network and sandbox settings', () => {
    expect(
      submission({
        networkAccess: NetworkAccess.ENABLED,
        configuration: {
          compilerOptions: '-O2',
          commandLineArguments: '--fast',
        },
        sandbox: { maxProcesses: 4, maxFileSize: 2048 },
      }),
    ).toMatchObject({
      enable_network: true,
      compiler_options: '-O2',
      command_line_arguments: '--fast',
      max_processes_and_or_threads: 4,
      max_file_size: 2,
    });
  });

  it('sends the entry point as the source and the other files as an archive', () => {
    const body = submission({}, [util, main]);

    expect(decode(body.source_code)).toBe(main.content);
    expect(entries(body.additional_files)).toEqual(['lib/util.py']);
    expect(read(body.additional_files, 'lib/util.py')).toBe('X = 1');
  });

  it.each([
    ['without an entry point', null],
    ['whose entry point is missing', 'app.py'],
  ])('refuses a multi-file project %s', (_case, entryPoint) => {
    expect(() => submission({ entryPoint }, [util, main])).toThrow(
      expect.objectContaining({
        kind: ProviderErrorKind.UNSUPPORTED,
        message: 'A multi-file project needs an entry point or a run command',
      }),
    );
  });

  it('runs a single file without naming an entry point', () => {
    expect(decode(submission({ entryPoint: null }).source_code)).toBe(
      main.content,
    );
  });

  it('packs a project with run and compile scripts', () => {
    const body = submission(
      {
        providerLanguageKey: '89',
        compileCommand: 'javac Main.java',
        runCommand: 'java Main',
        environment: { GREETING: "it's fine" },
      },
      [{ path: 'Main.java', content: 'class Main {}' }],
    );

    expect(body.language_id).toBe(89);
    expect(body.source_code).toBeUndefined();
    expect(entries(body.additional_files).sort()).toEqual([
      'Main.java',
      'compile',
      'run',
    ]);
    expect(read(body.additional_files, 'run')).toBe(
      "#!/bin/bash\nexport GREETING='it'\\''s fine'\njava Main\n",
    );
    expect(read(body.additional_files, 'compile')).toContain('javac Main.java');
  });

  it.each([
    [
      'environment variables without a run command',
      { environment: { A: '1' } },
      [main],
    ],
    [
      'several files without an entry point',
      { entryPoint: null },
      [main, util],
    ],
    [
      'a language key that is not a number',
      { providerLanguageKey: 'py' },
      [main],
    ],
  ])('refuses %s', (_case, settings, files) => {
    expect(() => submission(settings, files)).toThrow(
      expect.objectContaining({
        kind: ProviderErrorKind.UNSUPPORTED,
        retryable: false,
      }),
    );
  });

  it('refuses learner files named like the run scripts', () => {
    expect(() =>
      submission({ runCommand: 'bash main.sh', entryPoint: null }, [
        { path: 'run', content: 'rm -rf /' },
      ]),
    ).toThrow(expect.objectContaining({ kind: ProviderErrorKind.REJECTED }));
  });
});

describe('judge0LimitProblems', () => {
  const config: Judge0ConfigInfo = {
    max_cpu_time_limit: 15,
    max_wall_time_limit: 20,
    max_memory_limit: 512_000,
    max_max_processes_and_or_threads: 120,
    max_max_file_size: 4096,
    allow_enable_network: false,
  };

  it('accepts limits within the maximums', () => {
    expect(
      judge0LimitProblems(
        executionSettings({
          timeLimit: 15_000,
          timeout: 20_000,
          memoryLimit: 500,
          sandbox: { maxProcesses: 120, maxFileSize: 4096 * 1024 },
        }),
        config,
      ),
    ).toEqual([]);
  });

  it('lists every limit above the maximums', () => {
    expect(
      judge0LimitProblems(
        executionSettings({
          timeLimit: 15_001,
          timeout: 20_001,
          memoryLimit: 501,
          networkAccess: NetworkAccess.ENABLED,
          sandbox: { maxProcesses: 121, maxFileSize: 4096 * 1024 + 1 },
        }),
        config,
      ),
    ).toEqual([
      'timeLimit must be at most 15000 ms on this Judge0',
      'timeout must be at most 20000 ms on this Judge0',
      'memoryLimit must be at most 500 MB on this Judge0',
      'sandbox.maxProcesses must be at most 120 processes on this Judge0',
      'sandbox.maxFileSize must be at most 4194304 bytes on this Judge0',
      'networkAccess cannot be enabled on this Judge0',
    ]);
  });
});
