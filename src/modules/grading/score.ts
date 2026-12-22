import { RoundingMode } from '@/common/constants.common';

export interface RoundingRule {
  scorePrecision: number;
  roundingMode: RoundingMode;
}

const ROUNDERS: Record<RoundingMode, (value: number) => number> = {
  [RoundingMode.HALF_UP]: Math.round,
  [RoundingMode.DOWN]: Math.floor,
  [RoundingMode.UP]: Math.ceil,
};

function shift(value: number, exponent: number): number {
  const [mantissa, current = '0'] = String(value).split('e');

  return Number(`${mantissa}e${Number(current) + exponent}`);
}

function assertFinite(value: number, label: string) {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${label} must be a finite number`);
  }
}

export function roundScore(value: number, rule: RoundingRule): number {
  assertFinite(value, 'Score');

  const magnitude = ROUNDERS[rule.roundingMode](
    shift(Math.abs(value), rule.scorePrecision),
  );
  const rounded = shift(magnitude, -rule.scorePrecision);

  return value < 0 && rounded !== 0 ? -rounded : rounded;
}

export function finalScore(
  rawScore: number,
  maxScore: number,
  rule: RoundingRule,
): number {
  assertFinite(maxScore, 'Maximum score');

  const bounded = Math.min(Math.max(rawScore, 0), maxScore);

  return Math.min(roundScore(bounded, rule), maxScore);
}

export function scorePercentage(score: number, maxScore: number): number {
  if (maxScore <= 0) throw new RangeError('Maximum score must be positive');

  return roundScore((score / maxScore) * 100, {
    scorePrecision: 2,
    roundingMode: RoundingMode.HALF_UP,
  });
}

export function isPassing(percentage: number, passingPercentage: number) {
  return percentage >= passingPercentage;
}
