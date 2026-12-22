import { posix } from 'path';

import type { ExecutionSettings } from '@/database/models/execution.models';
import type { SourceFile } from '@/database/models/submissions.models';
import { InvalidExecutionRequestError } from './execution-provider.error';
import type { ExecutionRequest } from './execution-provider';

const MAX_PATH_LENGTH = 500;

export function executionRequestErrors(
  settings: ExecutionSettings,
  files: SourceFile[],
  stdin: string | null = null,
): string[] {
  const errors: string[] = [];
  const paths = new Set<string>();

  if (!files.length) errors.push('At least one source file is required');

  for (const file of files) {
    const problem = pathProblem(file.path);

    if (problem) errors.push(`"${file.path}" ${problem}`);
    else if (paths.has(posix.normalize(file.path))) {
      errors.push(`"${file.path}" is submitted more than once`);
    }

    paths.add(posix.normalize(file.path));
  }

  const sourceSize = files.reduce(
    (total, file) => total + Buffer.byteLength(file.content),
    0,
  );
  if (sourceSize > settings.maxSourceSize) {
    errors.push(
      `The source is ${sourceSize} bytes; the limit is ${settings.maxSourceSize}`,
    );
  }

  if (settings.entryPoint && !paths.has(posix.normalize(settings.entryPoint))) {
    errors.push(`The entry point "${settings.entryPoint}" is missing`);
  }

  if (stdin && Buffer.byteLength(stdin) > settings.maxSourceSize) {
    errors.push('The program input is too large');
  }

  return errors;
}

export function buildExecutionRequest(
  correlationId: string,
  settings: ExecutionSettings,
  files: SourceFile[],
  stdin: string | null = null,
): ExecutionRequest {
  const errors = executionRequestErrors(settings, files, stdin);

  if (errors.length) throw new InvalidExecutionRequestError(errors);

  return { correlationId, settings, files, stdin };
}

function pathProblem(path: string) {
  if (!path || path.length > MAX_PATH_LENGTH) return 'is not a valid path';
  if (path.includes('\0') || path.includes('\\')) {
    return 'contains forbidden characters';
  }
  if (posix.isAbsolute(path)) return 'must be a relative path';

  const normalized = posix.normalize(path);
  if (normalized === '.' || normalized.endsWith('/')) {
    return 'must name a file';
  }
  if (normalized === '..' || normalized.startsWith('../')) {
    return 'must stay inside the project';
  }

  return null;
}
