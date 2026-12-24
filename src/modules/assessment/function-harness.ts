import { posix } from 'path';

import type { FunctionInvocation } from '@/database/models/assessment.models';
import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';
import { InvalidExecutionRequestError } from '../execution/execution-provider.error';

export const RESULT_MARKER = '__SIXCODE_RESULT__';

type HarnessLanguage = 'python' | 'javascript';

const LANGUAGES: Record<string, HarnessLanguage> = {
  python: 'python',
  python3: 'python',
  javascript: 'javascript',
  js: 'javascript',
  node: 'javascript',
  nodejs: 'javascript',
};

export const PYTHON_HARNESS_FILE = '__sixcode_harness__.py';

const JAVASCRIPT_PRELUDE =
  ";global.__sixcodePayload = require('fs').readFileSync(0, 'utf8');";

const JAVASCRIPT_DIRECTIVES = /^(#![^\n]*\n)?(\s*(['"])use strict\3)?/;

const JAVASCRIPT_HARNESS = `
;(() => {
  const payload = JSON.parse(global.__sixcodePayload);
  const target = eval(payload.function);
  Promise.resolve(target(...payload.arguments)).then(
    (value) => {
      process.stdout.write('\\n${RESULT_MARKER}' + JSON.stringify(value === undefined ? null : value) + '\\n');
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
})();
`;

function pythonHarness(entry: string) {
  const module = posix.basename(entry).replace(/\.py$/, '');

  return `import io, json, os, runpy, sys


def __sixcode_call(entry, module):
    payload = json.loads(sys.stdin.read())
    sys.stdin = io.StringIO("")
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), entry)
    sys.path[0] = os.path.dirname(path)
    names = payload["function"].split(".")
    target = runpy.run_path(path, run_name=module)[names[0]]
    for name in names[1:]:
        target = getattr(target, name)
    value = target(*payload["arguments"])
    sys.stdout.write("\\n${RESULT_MARKER}" + json.dumps(value, allow_nan=False) + "\\n")


__sixcode_call(${JSON.stringify(entry)}, ${JSON.stringify(module)})
`;
}

export type FunctionResult =
  { returned: true; value: unknown } | { returned: false };

export interface HarnessedProgram {
  settings: ExecutionSettings;
  files: SourceFile[];
}

export function functionHarnessErrors(
  settings: ExecutionSettings,
  files: SourceFile[],
): string[] {
  const errors: string[] = [];
  const language = harnessLanguage(settings);

  if (!language) {
    errors.push(
      `Function assessments support Python and JavaScript, not ${settings.language}`,
    );
  }
  if (settings.runCommand) {
    errors.push('Function assessments cannot use a custom run command');
  }
  if (!entryFile(settings, files)) {
    errors.push('A function assessment needs an entry point');
  }
  if (
    language === 'python' &&
    files.some((file) => posix.normalize(file.path) === PYTHON_HARNESS_FILE)
  ) {
    errors.push(`"${PYTHON_HARNESS_FILE}" is reserved for the test harness`);
  }

  return errors;
}

export function withFunctionHarness(
  settings: ExecutionSettings,
  files: SourceFile[],
): HarnessedProgram {
  const errors = functionHarnessErrors(settings, files);
  if (errors.length) throw new InvalidExecutionRequestError(errors);

  const entry = entryFile(settings, files)!;

  if (harnessLanguage(settings) === 'python') {
    return {
      settings: { ...settings, entryPoint: PYTHON_HARNESS_FILE },
      files: [
        ...files,
        {
          path: PYTHON_HARNESS_FILE,
          content: pythonHarness(posix.normalize(entry.path)),
        },
      ],
    };
  }

  return {
    settings,
    files: files.map((file) =>
      file === entry
        ? {
            ...file,
            content: `${withPrelude(file.content)}${JAVASCRIPT_HARNESS}`,
          }
        : file,
    ),
  };
}

export function functionPayload(invocation: FunctionInvocation) {
  return JSON.stringify({
    function: invocation.functionName,
    arguments: invocation.arguments,
  });
}

export function functionResult(stdout: string | null): FunctionResult {
  const line = (stdout ?? '')
    .split('\n')
    .findLast((candidate) => candidate.startsWith(RESULT_MARKER));
  if (line === undefined) return { returned: false };

  try {
    return {
      returned: true,
      value: JSON.parse(line.slice(RESULT_MARKER.length)) as unknown,
    };
  } catch {
    return { returned: false };
  }
}

function withPrelude(content: string) {
  const [head] = JAVASCRIPT_DIRECTIVES.exec(content)!;

  return `${head}${JAVASCRIPT_PRELUDE}${content.slice(head.length)}`;
}

function harnessLanguage(settings: ExecutionSettings) {
  return LANGUAGES[settings.language.trim().toLowerCase()] ?? null;
}

function entryFile(settings: ExecutionSettings, files: SourceFile[]) {
  if (!settings.entryPoint) return files.length === 1 ? files[0] : null;

  const target = posix.normalize(settings.entryPoint);
  return files.find((file) => posix.normalize(file.path) === target) ?? null;
}
