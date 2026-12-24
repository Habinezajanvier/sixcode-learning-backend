import { ConfigService } from '@nestjs/config';

import {
  CompilationStatus,
  ExecutionRunStatus,
} from '@/common/constants.common';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';
import {
  functionPayload,
  functionResult,
  withFunctionHarness,
} from '@/modules/assessment/function-harness';
import { buildExecutionRequest } from '@/modules/execution/execution-request';
import { Judge0Adapter } from '@/modules/execution/judge0/judge0.adapter';
import { Judge0Client } from '@/modules/execution/judge0/judge0.client';
import { loadJudge0Settings } from '@/modules/execution/judge0/judge0.config';
import { runExecution } from '@/modules/execution/run-execution';
import { executionSettings } from '../support/execution';

const settings = loadJudge0Settings(
  new ConfigService({
    JUDGE0_URL: process.env.JUDGE0_URL,
    JUDGE0_AUTH_HEADER: process.env.JUDGE0_AUTH_HEADER,
    JUDGE0_AUTH_TOKEN: process.env.JUDGE0_AUTH_TOKEN ?? 'judge0-dev-token',
  }),
);
const adapter = new Judge0Adapter(
  new Judge0Client(settings),
  settings.languageCacheMs,
);

async function run(
  files: SourceFile[],
  overrides: Partial<ExecutionSettings> = {},
  stdin: string | null = null,
) {
  const request = buildExecutionRequest(
    'live',
    executionSettings({ memoryLimit: 500, ...overrides }),
    files,
    stdin,
  );
  const { result } = await runExecution(adapter, request, {
    deadlineMs: 120_000,
    pollIntervalMs: 1000,
  });

  return result;
}

const python = (content: string) => [{ path: 'main.py', content }];
const cpp = { providerLanguageKey: '54', entryPoint: 'main.cpp' };

describe('Judge0 (live)', () => {
  it('runs a Python program with input', async () => {
    await expect(
      run(python('print(input()[::-1])'), {}, 'hello'),
    ).resolves.toMatchObject({
      status: ExecutionRunStatus.COMPLETED,
      compilation: CompilationStatus.NOT_REQUIRED,
      stdout: 'olleh\n',
      exitCode: 0,
    });
  });

  it('reports a runtime error with its traceback', async () => {
    const result = await run(python('print(1 / 0)'));

    expect(result.status).toBe(ExecutionRunStatus.RUNTIME_ERROR);
    expect(result.stderr).toContain('ZeroDivisionError');
  });

  it('stops a program that runs past the time limit', async () => {
    await expect(
      run(python('while True:\n    pass'), { timeLimit: 1000 }),
    ).resolves.toMatchObject({
      status: ExecutionRunStatus.TIME_LIMIT_EXCEEDED,
    });
  });

  it('compiles C++ and reports compiler errors', async () => {
    await expect(
      run(
        [
          {
            path: 'main.cpp',
            content: '#include <iostream>\nint main() { std::cout << 6 * 7; }',
          },
        ],
        cpp,
      ),
    ).resolves.toMatchObject({
      status: ExecutionRunStatus.COMPLETED,
      compilation: CompilationStatus.SUCCEEDED,
      stdout: '42',
    });

    const broken = await run(
      [{ path: 'main.cpp', content: 'int main() { return x; }' }],
      cpp,
    );
    expect(broken).toMatchObject({
      status: ExecutionRunStatus.COMPILATION_ERROR,
      compilation: CompilationStatus.FAILED,
    });
    expect(broken.compileOutput).toContain('x');
  });

  it('runs a multi-file project from its entry point', async () => {
    await expect(
      run([
        {
          path: 'main.py',
          content: 'from helpers import greet\nprint(greet())',
        },
        { path: 'helpers.py', content: 'def greet():\n    return "hi"' },
      ]),
    ).resolves.toMatchObject({
      status: ExecutionRunStatus.COMPLETED,
      stdout: 'hi\n',
    });
  });

  it('runs a scripted project with its environment', async () => {
    await expect(
      run(
        [
          {
            path: 'main.sh',
            content: 'echo "$GREETING from $(cat data/name.txt)"',
          },
          { path: 'data/name.txt', content: 'judge0' },
        ],
        {
          providerLanguageKey: '89',
          entryPoint: null,
          runCommand: 'bash main.sh',
          environment: { GREETING: "it's" },
        },
      ),
    ).resolves.toMatchObject({
      status: ExecutionRunStatus.COMPLETED,
      stdout: "it's from judge0\n",
    });
  });

  it('checks profile limits against the Judge0 maximums', async () => {
    await expect(
      adapter.checkLimits(executionSettings({ memoryLimit: 500 })),
    ).resolves.toEqual([]);
    await expect(
      adapter.checkLimits(executionSettings({ timeout: 60_000 })),
    ).resolves.toEqual(['timeout must be at most 20000 ms on this Judge0']);
  });

  it.each([
    [
      'Python',
      { language: 'python', providerLanguageKey: '71', entryPoint: 'main.py' },
      'def add(a, b):\n    print("working")\n    return {"sum": a + b}\nif __name__ == "__main__":\n    input()',
    ],
    [
      'JavaScript',
      {
        language: 'javascript',
        providerLanguageKey: '63',
        entryPoint: 'main.js',
        memoryLimit: 1000,
      },
      "'use strict';\nrequire('fs').readFileSync(0, 'utf8');\nconst add = (a, b) => { console.log('working'); return { sum: a + b }; };",
    ],
  ])(
    'returns the value of a %s function',
    async (_language, overrides, source) => {
      const settings = executionSettings({ memoryLimit: 500, ...overrides });
      const program = withFunctionHarness(settings, [
        { path: settings.entryPoint!, content: source },
      ]);
      const { result } = await runExecution(
        adapter,
        buildExecutionRequest(
          'live',
          program.settings,
          program.files,
          functionPayload({ functionName: 'add', arguments: [2, 3] }),
        ),
        { deadlineMs: 120_000, pollIntervalMs: 1000 },
      );

      expect(result.status).toBe(ExecutionRunStatus.COMPLETED);
      expect(functionResult(result.stdout)).toEqual({
        returned: true,
        value: { sum: 5 },
      });
    },
  );
});
