import { RoundingMode } from '@/common/constants.common';
import {
  finalScore,
  isPassing,
  roundScore,
  RoundingRule,
  scorePercentage,
} from './score';

const twoDecimals: RoundingRule = {
  scorePrecision: 2,
  roundingMode: RoundingMode.HALF_UP,
};

describe('roundScore', () => {
  it.each([
    [1.005, 1.01],
    [1.004, 1],
    [2.675, 2.68],
    [8.345, 8.35],
    [0.125, 0.13],
    [10, 10],
  ])('rounds %d half up to %d', (value, expected) => {
    expect(roundScore(value, twoDecimals)).toBe(expected);
  });

  it('rounds the repeating thirds of a partial score', () => {
    expect(roundScore((2 / 3) * 10, twoDecimals)).toBe(6.67);
    expect(roundScore((1 / 3) * 10, twoDecimals)).toBe(3.33);
  });

  it.each([
    [RoundingMode.HALF_UP, 0, 7.5, 8],
    [RoundingMode.HALF_UP, 1, 7.25, 7.3],
    [RoundingMode.DOWN, 2, 7.999, 7.99],
    [RoundingMode.DOWN, 0, 7.9, 7],
    [RoundingMode.UP, 2, 7.001, 7.01],
    [RoundingMode.UP, 0, 7.1, 8],
  ])(
    'rounds %s to %i decimals: %d becomes %d',
    (mode, precision, value, expected) => {
      expect(
        roundScore(value, { roundingMode: mode, scorePrecision: precision }),
      ).toBe(expected);
    },
  );

  it('handles very small and very large values', () => {
    expect(roundScore(1e-7, twoDecimals)).toBe(0);
    expect(roundScore(12345678.125, twoDecimals)).toBe(12345678.13);
  });

  it('rounds negative values symmetrically', () => {
    expect(roundScore(-1.005, twoDecimals)).toBe(-1.01);
    expect(roundScore(-0.001, twoDecimals)).toBe(0);
  });

  it('rejects values that are not finite', () => {
    expect(() => roundScore(Number.NaN, twoDecimals)).toThrow(RangeError);
    expect(() => roundScore(Infinity, twoDecimals)).toThrow(RangeError);
  });
});

describe('finalScore', () => {
  it('never exceeds the maximum, even when rounding up', () => {
    expect(finalScore(12, 10, twoDecimals)).toBe(10);
    expect(
      finalScore(7.5, 7.5, {
        scorePrecision: 0,
        roundingMode: RoundingMode.UP,
      }),
    ).toBe(7.5);
    expect(
      finalScore(7.2, 7.5, {
        scorePrecision: 0,
        roundingMode: RoundingMode.UP,
      }),
    ).toBe(7.5);
  });

  it('never goes below zero', () => {
    expect(finalScore(-3, 10, twoDecimals)).toBe(0);
  });

  it('rounds scores within the range', () => {
    expect(finalScore((2 / 3) * 10, 10, twoDecimals)).toBe(6.67);
  });

  it('rejects a maximum that is not finite', () => {
    expect(() => finalScore(1, Number.NaN, twoDecimals)).toThrow(RangeError);
  });
});

describe('scorePercentage', () => {
  it('returns a percentage rounded to two decimals', () => {
    expect(scorePercentage(6.67, 10)).toBe(66.7);
    expect(scorePercentage(1, 3)).toBe(33.33);
    expect(scorePercentage(20, 20)).toBe(100);
    expect(scorePercentage(0, 20)).toBe(0);
  });

  it('rejects a maximum that is not positive', () => {
    expect(() => scorePercentage(0, 0)).toThrow(RangeError);
  });
});

describe('isPassing', () => {
  it('passes at or above the passing percentage', () => {
    expect(isPassing(60, 60)).toBe(true);
    expect(isPassing(59.99, 60)).toBe(false);
    expect(isPassing(0, 0)).toBe(true);
  });
});
