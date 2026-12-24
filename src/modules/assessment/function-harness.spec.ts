import { execFileSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { executionSettings } from '../../../test/support/execution';
import {
  functionHarnessErrors,
  functionPayload,
  functionResult,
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
  file: string,
  content: string,
  stdin: string,
): { stdout: string; failed: boolean } {
  const directory = mkdtempSync(join(tmpdir(), 'harness-'));
  writeFileSync(join(directory, file), content);

  try {
    const stdout = execFileSync(command, [file], {
      cwd: directory,
      input: stdin,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { stdout, failed: false };
  } catch (error) {
    return {
      stdout: String((error as { stdout?: string }).stdout ?? ''),
      failed: true,
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function call(
  settings: typeof python,
  source: string,
  functionName: string,
  args: unknown[],
) {
  const file = settings.entryPoint!;
  const [harnessed] = withFunctionHarness(settings, [
    { path: file, content: source },
  ]);
  const { stdout, failed } = run(
    settings === python ? 'python3' : 'node',
    file,
    harnessed.content,
    functionPayload({ functionName, arguments: args }),
  );

  return { result: functionResult(stdout), failed };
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

    it('appends the harness to the entry point only', () => {
      const files = withFunctionHarness(python, [
        { path: 'util.py', content: 'X = 1' },
        { path: 'main.py', content: 'def f(): pass' },
      ]);

      expect(files[0]).toEqual({ path: 'util.py', content: 'X = 1' });
      expect(files[1].content).toMatch(
        /^def f\(\): pass\n\ndef __sixcode_call/,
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
      expect(call(settings, source, 'add', [2, 3])).toEqual({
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
      expect(call(settings, source, 'boom', [])).toEqual({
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
});
