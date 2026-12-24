import { parseByteRange, UNSATISFIABLE_RANGE } from './byte-range.helper';

describe('parseByteRange', () => {
  const size = 1000;

  it.each([
    ['bytes=0-499', { start: 0, end: 499 }],
    ['bytes=500-', { start: 500, end: 999 }],
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=900-5000', { start: 900, end: 999 }],
    [' bytes=10-10 ', { start: 10, end: 10 }],
  ])('reads %p', (header, expected) => {
    expect(parseByteRange(header, size)).toEqual(expected);
  });

  it.each([
    [undefined],
    ['bytes=0-'],
    ['bytes=-5000'],
    ['bytes=0-999'],
    ['bytes=0-1,5-9'],
    ['items=0-10'],
    ['bytes=-'],
    ['bytes=500-100'],
    ['bytes=99999999999999999999-'],
  ])('sends the whole file for %p', (header) => {
    expect(parseByteRange(header, size)).toBeNull();
  });

  it.each([['bytes=1000-'], ['bytes=5000-6000'], ['bytes=-0']])(
    'refuses %p as unsatisfiable',
    (header) => {
      expect(parseByteRange(header, size)).toBe(UNSATISFIABLE_RANGE);
    },
  );
});
