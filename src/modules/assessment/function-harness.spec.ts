import { execFileSync } from 'child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';

import type { SourceFile } from '@/database/models/submissions.models';

import { executionSettings } from '../../../test/support/execution';
import {
  functionHarnessErrors,
  functionPayload,
  functionResult,
  PYTHON_HARNESS_FILE,
  RESULT_MARKER,
  withFunctionHarness,
} from './function-harness';

const python = executionSettings({ language: 'python', entryPoint: 'main.py' });
const javascript = executionSettings({
  language: 'javascript',
  providerLanguageKey: '63',
  entryPoint: 'main.js',
});

function run(
  command: string,
  entry: string,
  files: SourceFile[],
  stdin: string,
): { stdout: string; stderr: string; failed: boolean } {
  const directory = mkdtempSync(join(tmpdir(), 'harness-'));
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }

  try {
    const stdout = execFileSync(command, [entry], {
      cwd: directory,
      input: stdin,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { stdout, stderr: '', failed: false };
  } catch (error) {
    const output = error as { stdout?: string; stderr?: string };
    return {
      stdout: String(output.stdout ?? ''),
      stderr: String(output.stderr ?? ''),
      failed: true,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function call(
  settings: typeof python,
  source: string | SourceFile[],
  functionName: string,
  args: unknown[],
) {
  const files =
    typeof source === 'string'
      ? [{ path: settings.entryPoint!, content: source }]
      : source;
  const program = withFunctionHarness(settings, files);
  const { stdout, stderr, failed } = run(
    settings.language === 'python' ? 'python3' : 'node',
    program.settings.entryPoint!,
    program.files,
    functionPayload({ functionName, arguments: args }),
  );

  return { result: functionResult(stdout), stderr, failed };
}

describe('function harness', () => {
  describe('setup', () => {
    it('supports Python and JavaScript entry points', () => {
      expect(
        functionHarnessErrors(python, [{ path: 'main.py', content: '' }]),
      ).toEqual([]);
      expect(
        functionHarnessErrors(
          executionSettings({ language: 'Node', entryPoint: null }),
          [{ path: 'index.js', content: '' }],
        ),
      ).toEqual([]);
    });

    it('refuses other languages, run commands and projects without an entry point', () => {
      expect(
        functionHarnessErrors(
          executionSettings({
            language: 'c',
            entryPoint: null,
            runCommand: './run',
          }),
          [
            { path: 'a.c', content: '' },
            { path: 'b.c', content: '' },
          ],
        ),
      ).toEqual([
        'Function assessments support Python and JavaScript, not c',
        'Function assessments cannot use a custom run command',
        'A function assessment needs an entry point',
      ]);
    });

    it('refuses an entry point the submission does not contain', () => {
      expect(
        functionHarnessErrors(python, [{ path: 'other.py', content: '' }]),
      ).toEqual(['A function assessment needs an entry point']);
      expect(
        functionHarnessErrors(python, [{ path: './main.py', content: '' }]),
      ).toEqual([]);
    });

    it('runs Python through a separate harness file', () => {
      const learner = [
        { path: 'util.py', content: 'X = 1' },
        { path: 'main.py', content: 'def f(): pass' },
      ];
      const { settings, files } = withFunctionHarness(python, learner);

      expect(settings).toEqual({ ...python, entryPoint: PYTHON_HARNESS_FILE });
      expect(files.slice(0, 2)).toEqual(learner);
      expect(files[2].path).toBe(PYTHON_HARNESS_FILE);
      expect(files[2].content).toContain('__sixcode_call("main.py", "main")');
    });

    it('reserves the Python harness file name', () => {
      expect(
        functionHarnessErrors(python, [
          { path: 'main.py', content: '' },
          { path: PYTHON_HARNESS_FILE, content: '' },
        ]),
      ).toEqual([`"${PYTHON_HARNESS_FILE}" is reserved for the test harness`]);
    });

    it('wraps the JavaScript entry point without moving its lines', () => {
      const { settings, files } = withFunctionHarness(javascript, [
        { path: 'util.js', content: 'module.exports = 1;' },
        { path: 'main.js', content: "'use strict'\nfunction f() {}" },
      ]);

      expect(settings).toBe(javascript);
      expect(files[0]).toEqual({
        path: 'util.js',
        content: 'module.exports = 1;',
      });
      expect(files[1].content).toMatch(
        /^'use strict';global\.__sixcodePayload = [^\n]+\nfunction f\(\) \{\}\n;\(\(\) => \{/,
      );
    });

    it('throws for an unsupported setup', () => {
      expect(() =>
        withFunctionHarness(executionSettings({ language: 'c' }), [
          { path: 'main.py', content: '' },
        ]),
      ).toThrow('Function assessments support Python and JavaScript, not c');
    });
  });

  describe('result', () => {
    it('reads the last result line', () => {
      expect(
        functionResult(
          `${RESULT_MARKER}1\nnoise\n${RESULT_MARKER}{"a":[1,null]}\n`,
        ),
      ).toEqual({ returned: true, value: { a: [1, null] } });
    });

    it('reports no result without a valid result line', () => {
      expect(functionResult('42\n')).toEqual({ returned: false });
      expect(functionResult(null)).toEqual({ returned: false });
      expect(functionResult(`${RESULT_MARKER}{oops\n`)).toEqual({
        returned: false,
      });
    });
  });

  describe.each([
    [
      'Python',
      python,
      [
        'import math',
        'def add(a, b):',
        '    print("debugging")',
        '    return a + b',
        'class Shapes:',
        '    @staticmethod',
        '    def area(r):',
        '        return round(math.pi * r * r, 2)',
        'def first(items):',
        '    return items[0]',
        'def boom():',
        '    raise ValueError("bad")',
      ].join('\n'),
    ],
    [
      'JavaScript',
      javascript,
      [
        'const add = (a, b) => { console.log("debugging"); return a + b; };',
        'const Shapes = { area: (r) => Math.round(Math.PI * r * r * 100) / 100 };',
        'function first(items) { return items[0]; }',
        'async function boom() { throw new Error("bad"); }',
      ].join('\n'),
    ],
  ])('%s', (_language, settings, source) => {
    it('returns the value of the called function despite other output', () => {
      expect(call(settings, source, 'add', [2, 3])).toMatchObject({
        result: { returned: true, value: 5 },
        failed: false,
      });
    });

    it('calls a nested function and passes structured arguments', () => {
      expect(call(settings, source, 'Shapes.area', [2]).result).toEqual({
        returned: true,
        value: 12.57,
      });
      expect(
        call(settings, source, 'first', [[{ a: [1, 2] }, 3]]).result,
      ).toEqual({
        returned: true,
        value: { a: [1, 2] },
      });
    });

    it('fails without a result when the function throws', () => {
      expect(call(settings, source, 'boom', [])).toMatchObject({
        result: { returned: false },
        failed: true,
      });
    });

    it('fails without a result when the function does not exist', () => {
      expect(call(settings, source, 'missing', [])).toMatchObject({
        result: { returned: false },
        failed: true,
      });
    });
  });

  describe('learner programs', () => {
    it('keeps the payload away from Python code that reads stdin', () => {
      const source = [
        'def add(a, b):',
        '    return a + b',
        'if __name__ == "__main__":',
        '    print(input())',
      ].join('\n');

      expect(call(python, source, 'add', [2, 3]).result).toEqual({
        returned: true,
        value: 5,
      });
    });

    it('gives Python code that reads stdin at import an empty input', () => {
      const source =
        'import sys\nDATA = sys.stdin.read()\ndef data():\n    return DATA';

      expect(call(python, source, 'data', []).result).toEqual({
        returned: true,
        value: '',
      });
    });

    it('keeps the payload away from JavaScript code that reads stdin', () => {
      const source = [
        "const data = require('fs').readFileSync(0, 'utf8');",
        'const add = (a, b) => a + b + data.length;',
      ].join('\n');

      expect(call(javascript, source, 'add', [2, 3]).result).toEqual({
        returned: true,
        value: 5,
      });
    });

    it('keeps JavaScript strict mode', () => {
      const source =
        "'use strict';\nfunction strict() { return this === undefined; }";

      expect(call(javascript, source, 'strict', []).result).toEqual({
        returned: true,
        value: true,
      });
    });

    it('reports errors on the learner line numbers', () => {
      const pythonError = call(
        python,
        'def boom():\n\n    raise ValueError("bad")',
        'boom',
        [],
      );
      const javascriptError = call(
        javascript,
        'function boom() {\n\n  throw new Error("bad");\n}',
        'boom',
        [],
      );

      expect(pythonError.stderr).toMatch(/main\.py", line 3/);
      expect(javascriptError.stderr).toMatch(/main\.js:3/);
    });

    it('lets Python import modules next to the entry point', () => {
      expect(
        call(
          { ...python, entryPoint: 'src/main.py' },
          [
            { path: 'src/util.py', content: 'def twice(x):\n    return x * 2' },
            {
              path: 'src/main.py',
              content:
                'from util import twice\ndef run(x):\n    return twice(x)',
            },
          ],
          'run',
          [4],
        ).result,
      ).toEqual({ returned: true, value: 8 });
    });
  });
});
