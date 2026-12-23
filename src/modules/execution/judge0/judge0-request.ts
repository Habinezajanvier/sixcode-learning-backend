import { posix } from 'path';

import { ExecutionProvider, NetworkAccess } from '@/common/constants.common';
import type { SourceFile } from '@/database/models/submissions.models';
import { createZip, type ZipEntry } from '@/utils/zip';
import type { ExecutionLimits, ExecutionRequest } from '../execution-provider';
import {
  ExecutionProviderError,
  ProviderErrorKind,
} from '../execution-provider.error';
import type { Judge0ConfigInfo, Judge0SubmissionRequest } from './judge0.types';

const SCRIPT_FILES = new Set(['compile', 'run']);

export function judge0LanguageId(key: string | null) {
  const id = Number(key);

  if (!key || !Number.isInteger(id) || id <= 0) {
    throw unsupported(`"${key}" is not a Judge0 language id`);
  }

  return id;
}

export function toJudge0Submission(
  request: ExecutionRequest,
): Judge0SubmissionRequest {
  const { settings, files, stdin } = request;
  const options = settings.configuration;

  const body: Judge0SubmissionRequest = {
    language_id: judge0LanguageId(settings.providerLanguageKey),
    cpu_time_limit: settings.timeLimit / 1000,
    wall_time_limit: settings.timeout / 1000,
    memory_limit: settings.memoryLimit * 1024,
    enable_network: settings.networkAccess === NetworkAccess.ENABLED,
    redirect_stderr_to_stdout: false,
    ...(stdin !== null && { stdin: base64(stdin) }),
    ...(typeof options.compilerOptions === 'string' && {
      compiler_options: options.compilerOptions,
    }),
    ...(typeof options.commandLineArguments === 'string' && {
      command_line_arguments: options.commandLineArguments,
    }),
    ...(settings.sandbox.maxProcesses && {
      max_processes_and_or_threads: settings.sandbox.maxProcesses,
    }),
    ...(settings.sandbox.maxFileSize && {
      max_file_size: Math.ceil(settings.sandbox.maxFileSize / 1024),
    }),
  };

  if (settings.runCommand) {
    return { ...body, additional_files: scriptedProject(request) };
  }

  if (Object.keys(settings.environment).length) {
    throw unsupported(
      'Environment variables need a run command with the Judge0 provider',
    );
  }

  const entry = entryFile(settings.entryPoint, files);
  const others = files.filter((file) => file !== entry);

  return {
    ...body,
    source_code: base64(entry.content),
    ...(others.length && { additional_files: zipBase64(others) }),
  };
}

export function judge0LimitProblems(
  limits: ExecutionLimits,
  config: Judge0ConfigInfo,
) {
  const problems: string[] = [];
  const atMost = (name: string, value: number, max: number, unit: string) => {
    if (value > max) {
      problems.push(`${name} must be at most ${max} ${unit} on this Judge0`);
    }
  };

  atMost('timeLimit', limits.timeLimit, config.max_cpu_time_limit * 1000, 'ms');
  atMost('timeout', limits.timeout, config.max_wall_time_limit * 1000, 'ms');
  atMost(
    'memoryLimit',
    limits.memoryLimit,
    Math.floor(config.max_memory_limit / 1024),
    'MB',
  );
  if (limits.sandbox.maxProcesses) {
    atMost(
      'sandbox.maxProcesses',
      limits.sandbox.maxProcesses,
      config.max_max_processes_and_or_threads,
      'processes',
    );
  }
  if (limits.sandbox.maxFileSize) {
    atMost(
      'sandbox.maxFileSize',
      limits.sandbox.maxFileSize,
      config.max_max_file_size * 1024,
      'bytes',
    );
  }
  if (
    limits.networkAccess === NetworkAccess.ENABLED &&
    !config.allow_enable_network
  ) {
    problems.push('networkAccess cannot be enabled on this Judge0');
  }

  return problems;
}

function scriptedProject({ settings, files }: ExecutionRequest) {
  const clash = files.find((file) =>
    SCRIPT_FILES.has(posix.normalize(file.path)),
  );
  if (clash) {
    throw new ExecutionProviderError(
      ExecutionProvider.JUDGE0,
      ProviderErrorKind.REJECTED,
      `"${clash.path}" is reserved for the run scripts`,
    );
  }

  const exports = Object.entries(settings.environment)
    .map(([key, value]) => `export ${key}=${shellQuote(value)}\n`)
    .join('');
  const script = (command: string) => `#!/bin/bash\n${exports}${command}\n`;

  const entries: ZipEntry[] = [
    ...files,
    { path: 'run', content: script(settings.runCommand!) },
  ];
  if (settings.compileCommand) {
    entries.push({ path: 'compile', content: script(settings.compileCommand) });
  }

  return createZip(entries).toString('base64');
}

function entryFile(entryPoint: string | null, files: SourceFile[]) {
  if (entryPoint) {
    const target = posix.normalize(entryPoint);
    const entry = files.find((file) => posix.normalize(file.path) === target);
    if (entry) return entry;
  } else if (files.length === 1) {
    return files[0];
  }

  throw unsupported(
    'A multi-file project needs an entry point or a run command',
  );
}

function zipBase64(files: SourceFile[]) {
  return createZip(files).toString('base64');
}

function base64(text: string) {
  return Buffer.from(text).toString('base64');
}

function shellQuote(value: string) {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function unsupported(message: string) {
  return new ExecutionProviderError(
    ExecutionProvider.JUDGE0,
    ProviderErrorKind.UNSUPPORTED,
    message,
  );
}
