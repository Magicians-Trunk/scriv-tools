import { describe, expect, it } from 'vite-plus/test';
import { matches } from './diff.ts';

const sameLetter = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** `count` lines, each named `name` and its number, from `from`. */
const numbered = (name: string, from: number, count: number) =>
  Array.from({ length: count }, (_, at) => `${name} ${from + at}`);

/** A block of `first` lines then a block of 300, and the same two blocks the other way round. */
function swapped(first: number) {
  const [front, back] = [numbered('front', 0, first), numbered('back', 0, 300)];
  return { was: [...front, ...back], now: [...back, ...front] };
}

describe('matches', () => {
  it('finds what two texts start and end with', () => {
    expect(matches('abXcd', 'abYcd')).toEqual([
      { a: 0, b: 0, length: 2 },
      { a: 3, b: 3, length: 2 },
    ]);
  });

  it('finds common runs between them, taking equal elements as it is told', () => {
    expect(matches('xaby', 'zabw')).toEqual([{ a: 1, b: 1, length: 2 }]);
    expect(matches('xpy', 'zqpw')).toEqual([{ a: 1, b: 2, length: 1 }]);
    expect(matches('wpqx', 'ypz')).toEqual([{ a: 1, b: 1, length: 1 }]);
    expect(matches(['A'], ['a'], sameLetter)).toEqual([{ a: 0, b: 0, length: 1 }]);
  });

  it('leaves out empty lists, and lists with nothing in common', () => {
    expect(matches('', 'a')).toEqual([]);
    expect(matches('a'.repeat(3000), 'b'.repeat(3000))).toEqual([]);
  });

  it('matches every line between two changes far apart in a long file', () => {
    const was = Array.from({ length: 5000 }, (_, at) => `line ${at}`);
    const now = was.with(1000, 'changed').with(3000, 'changed too');
    expect(matches(was, now)).toEqual([
      { a: 0, b: 0, length: 1000 },
      { a: 1001, b: 1001, length: 1999 },
      { a: 3001, b: 3001, length: 1999 },
    ]);
  });

  it('matches every line kept between changes too many to search, as git does', () => {
    // Every other line changes, so the search stops in the longest stretches before it meets.
    const was = Array.from({ length: 1200 }, (_, at) => `line ${at}`);
    const now = was.map((line, at) => (at % 2 === 0 ? line : `changed ${at}`));
    expect(matches(was, now)).toEqual(
      Array.from({ length: 600 }, (_, at) => ({ a: 2 * at, b: 2 * at, length: 1 })),
    );
  });

  it('finds the longest common run where the search meets in its last round', () => {
    // The shortest way changes 512 lines, so the two searches meet in round 256, the last.
    const { was, now } = swapped(256);
    expect(matches(was, now)).toEqual([{ a: 256, b: 0, length: 300 }]);
  });

  it('keeps fewer lines than the longest common run where the search stops before it meets', () => {
    // The shortest way changes 514 lines, a round past the last. The shared start and end are
    // trimmed before the rounds are worked out, so their 64,000 lines add none.
    const { was, now } = swapped(257);
    const [start, end] = [numbered('start', 0, 32_000), numbered('end', 0, 32_000)];
    expect(matches([...start, ...was, ...end], [...start, ...now, ...end])).toEqual([
      { a: 0, b: 0, length: 32_000 },
      { a: 32_000, b: 32_300, length: 257 },
      { a: 32_557, b: 32_557, length: 32_000 },
    ]);
  });

  it('searches twice as many rounds from 65,533 lines in all', () => {
    // The first line of each list differs, and so does the last, so the trim takes none. Between
    // them, 32,208 lines match, then the 257 and 300 lines that swap places.
    const { was, now } = swapped(257);
    const middle = numbered('middle', 0, 32_208);
    const first = ['first was', ...middle, ...was];
    const second = ['first now', ...middle, ...now];
    // 65,532 lines in all: the search stops, and keeps the 257 lines.
    expect(matches(first, second).at(-1)).toEqual({ a: 32_209, b: 32_509, length: 257 });
    // 65,533 lines in all: the search goes on, and keeps the 300 lines.
    expect(matches([...first, 'last was'], second).at(-1)).toEqual({
      a: 32_466,
      b: 32_209,
      length: 300,
    });
  });

  it('finds a longest common run of lists that differ throughout', () => {
    const longest = (a: string, b: string): number =>
      a === '' || b === ''
        ? 0
        : a[0] === b[0]
          ? 1 + longest(a.slice(1), b.slice(1))
          : Math.max(longest(a.slice(1), b), longest(a, b.slice(1)));
    const pairs = [
      ['abcabba', 'cbabac'],
      ['xaxbxcx', 'abc'],
      ['abc', 'xaxbxcx'],
      ['aaab', 'baaa'],
      ['abcdef', 'fedcba'],
      ['abab', 'baba'],
      ['abcdefghijkl', 'xy'],
      ['xy', 'abcdefghijkl'],
      ['qabcdefghijklq', 'xqy'],
      ['xqy', 'qabcdefghijklq'],
    ];
    for (const [a, b] of pairs) {
      const found = matches(a!, b!);
      const total = found.reduce((sum, { length }) => sum + length, 0);
      expect(total).toBe(longest(a!, b!));
      for (const run of found) {
        expect(a!.slice(run.a, run.a + run.length)).toBe(b!.slice(run.b, run.b + run.length));
      }
    }
  });
});
