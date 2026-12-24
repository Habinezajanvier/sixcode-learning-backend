import { ComparisonMode } from '@/common/constants.common';
import type { ComparisonConfig } from '@/database/models/assessment.models';

export function normalizeOutput(text: string, config: ComparisonConfig) {
  let value = text;

  if (config.mode === ComparisonMode.TRIMMED) value = value.trim();
  if (config.mode === ComparisonMode.WHITESPACE_INSENSITIVE) {
    value = value.split(/\s+/).filter(Boolean).join(' ');
  }

  return config.caseSensitive ? value : value.toLowerCase();
}

export function outputMatches(
  actual: string | null,
  expected: string,
  config: ComparisonConfig,
) {
  if (config.mode === ComparisonMode.STRUCTURAL) {
    throw new Error('Program output is compared as text');
  }

  return (
    normalizeOutput(actual ?? '', config) === normalizeOutput(expected, config)
  );
}

export function valuesMatch(
  actual: unknown,
  expected: unknown,
  config: ComparisonConfig,
): boolean {
  if (typeof actual === 'number' && typeof expected === 'number') {
    return Math.abs(actual - expected) <= (config.numericTolerance ?? 0);
  }
  if (typeof actual === 'string' && typeof expected === 'string') {
    return config.caseSensitive
      ? actual === expected
      : actual.toLowerCase() === expected.toLowerCase();
  }
  if (Array.isArray(actual) || Array.isArray(expected)) {
    return (
      Array.isArray(actual) &&
      Array.isArray(expected) &&
      actual.length === expected.length &&
      actual.every((item, index) => valuesMatch(item, expected[index], config))
    );
  }
  if (isRecord(actual) && isRecord(expected)) {
    const keys = Object.keys(expected);

    return (
      Object.keys(actual).length === keys.length &&
      keys.every(
        (key) =>
          Object.hasOwn(actual, key) &&
          valuesMatch(actual[key], expected[key], config),
      )
    );
  }

  return actual === expected;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
