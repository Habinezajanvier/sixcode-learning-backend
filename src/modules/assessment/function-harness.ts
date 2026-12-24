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

const HARNESSES: Record<HarnessLanguage, string> = {
  python: `

def __sixcode_call():
    import json, sys
    payload = json.loads(sys.stdin.read())
    names = payload["function"].split(".")
    target = globals()[names[0]]
    for name in names[1:]:
        target = getattr(target, name)
    value = target(*payload["arguments"])
    sys.stdout.write("\\n${RESULT_MARKER}" + json.dumps(value, allow_nan=False) + "\\n")


__sixcode_call()
`,
  javascript: `
;(() => {
  const payload = JSON.parse(require('fs').readFileSync(0, 'utf8'));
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
`,
};

export type FunctionResult =
  { returned: true; value: unknown } | { returned: false };

export function functionHarnessErrors(
  settings: ExecutionSettings,
  files: SourceFile[],
): string[] {
  const errors: string[] = [];

  if (!harnessLanguage(settings)) {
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

  return errors;
}

export function withFunctionHarness(
  settings: ExecutionSettings,
  files: SourceFile[],
): SourceFile[] {
  const errors = functionHarnessErrors(settings, files);
  if (errors.length) throw new InvalidExecutionRequestError(errors);

  const entry = entryFile(settings, files)!;
  const harness = HARNESSES[harnessLanguage(settings)];

  return files.map((file) =>
    file === entry ? { ...file, content: `${file.content}${harness}` } : file,
  );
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

function harnessLanguage(settings: ExecutionSettings) {
  return LANGUAGES[settings.language.trim().toLowerCase()] ?? null;
}

function entryFile(settings: ExecutionSettings, files: SourceFile[]) {
  if (!settings.entryPoint) return files.length === 1 ? files[0] : null;

  const target = posix.normalize(settings.entryPoint);
  return files.find((file) => posix.normalize(file.path) === target) ?? null;
}
