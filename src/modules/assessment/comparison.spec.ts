import { ComparisonMode } from '@/common/constants.common';
import { outputMatches, valuesMatch } from './comparison';

const config = (mode: ComparisonMode, caseSensitive = true) => ({
  mode,
  caseSensitive,
});

describe('outputMatches', () => {
  it('compares exactly, including surrounding whitespace', () => {
    const exact = config(ComparisonMode.EXACT);

    expect(outputMatches('hello\n', 'hello\n', exact)).toBe(true);
    expect(outputMatches('hello\n', 'hello', exact)).toBe(false);
    expect(outputMatches('hello\r\n', 'hello\n', exact)).toBe(false);
  });

  it('ignores only surrounding whitespace when trimmed', () => {
    const trimmed = config(ComparisonMode.TRIMMED);

    expect(outputMatches('  hello\n\n', 'hello', trimmed)).toBe(true);
    expect(outputMatches('hel lo', 'hello', trimmed)).toBe(false);
    expect(outputMatches('a\n b', 'a\nb', trimmed)).toBe(false);
  });

  it('treats any run of whitespace as one space when whitespace-insensitive', () => {
    const loose = config(ComparisonMode.WHITESPACE_INSENSITIVE);

    expect(outputMatches('1  2\n3\t4 \n', '1 2 3 4', loose)).toBe(true);
    expect(outputMatches('12 3', '1 2 3', loose)).toBe(false);
    expect(outputMatches('\n', '', loose)).toBe(true);
  });

  it('ignores case only when configured', () => {
    expect(
      outputMatches('YES', 'yes', config(ComparisonMode.TRIMMED, false)),
    ).toBe(true);
    expect(outputMatches('YES', 'yes', config(ComparisonMode.TRIMMED))).toBe(
      false,
    );
  });

  it('treats a missing output as empty', () => {
    expect(outputMatches(null, '', config(ComparisonMode.EXACT))).toBe(true);
    expect(outputMatches(null, 'x', config(ComparisonMode.EXACT))).toBe(false);
  });

  it('refuses the structural mode', () => {
    expect(() =>
      outputMatches('1', '1', config(ComparisonMode.STRUCTURAL)),
    ).toThrow('Program output is compared as text');
  });
});

describe('valuesMatch', () => {
  const structural = config(ComparisonMode.STRUCTURAL);

  it('compares nested values, ignoring key order but not array order', () => {
    expect(
      valuesMatch(
        { b: [1, { c: true }], a: 'x' },
        { a: 'x', b: [1, { c: true }] },
        structural,
      ),
    ).toBe(true);
    expect(valuesMatch([1, 2], [2, 1], structural)).toBe(false);
    expect(valuesMatch({ a: 1 }, { a: 1, b: 2 }, structural)).toBe(false);
    expect(valuesMatch({ a: 1, c: 2 }, { a: 1, b: 2 }, structural)).toBe(false);
  });

  it('does not mix types', () => {
    expect(valuesMatch(1, '1', structural)).toBe(false);
    expect(valuesMatch(1, true, structural)).toBe(false);
    expect(valuesMatch(null, 0, structural)).toBe(false);
    expect(valuesMatch([], {}, structural)).toBe(false);
    expect(valuesMatch(null, null, structural)).toBe(true);
  });

  it('allows the configured numeric tolerance', () => {
    expect(valuesMatch(0.1 + 0.2, 0.3, structural)).toBe(false);
    expect(
      valuesMatch(0.1 + 0.2, 0.3, { ...structural, numericTolerance: 1e-9 }),
    ).toBe(true);
    expect(
      valuesMatch([1.05], [1], { ...structural, numericTolerance: 0.1 }),
    ).toBe(true);
  });

  it('ignores the case of strings only when configured', () => {
    expect(valuesMatch(['A'], ['a'], structural)).toBe(false);
    expect(
      valuesMatch(['A'], ['a'], { ...structural, caseSensitive: false }),
    ).toBe(true);
  });
});
