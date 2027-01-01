import { describe, expect, it, vi } from 'vite-plus/test';
import { lateSuffixes } from './layout-rows.ts';
import {
  lineBreaksEnd,
  partsAt,
  startsOf,
  stepsOf,
  textEnd,
  withBreaksBefore,
} from './text-parts.ts';
import type { TextPart } from './text-parts.ts';

const text = (written: string): TextPart => ({ kind: 'text', text: written });

/** Each text of up to `length` characters, each one of `letters`. */
const textsOf = (letters: readonly string[], length: number): string[] =>
  length === 0
    ? ['']
    : ['', ...textsOf(letters, length - 1).flatMap((rest) => letters.map((each) => each + rest))];

/** The checks of a fixed text that a call makes. */
function checksOf(call: () => unknown): number {
  const checks = vi.spyOn(String.prototype, 'startsWith');
  try {
    call();
    return checks.mock.calls.length;
  } finally {
    checks.mockRestore();
  }
}

/** Parts, and the pattern that matches the same: its choices are the same, in the same order. */
const PARTS: [string, TextPart[], RegExp, string[]][] = [
  [
    'lines between fixed texts',
    [{ kind: 'line', name: 'a' }, text('-'), { kind: 'line', name: 'b' }, text('-')],
    /(?<a>[^\n]*?)-(?<b>[^\n]*?)-/dy,
    ['-', 'x', '\n'],
  ],
  [
    'a run before a fixed text of the same characters',
    [{ kind: 'some', of: 'hashes', name: 'a' }, text('#'), { kind: 'line', name: 'b' }],
    /(?<a>#+)#(?<b>[^\n]*?)/dy,
    ['#', 'x', '\n'],
  ],
  [
    'a choice whose ways hold each other',
    [
      {
        kind: 'either',
        ways: [[text('['), { kind: 'some', of: 'name', name: 'a' }, text(']')], [text('[')], []],
      },
      { kind: 'line', name: 'b' },
      { kind: 'some', of: 'digits', name: 'c' },
    ],
    /(?:\[(?<a>[^\]\n]+)\]|\[|)(?<b>[^\n]*?)(?<c>\d+)/dy,
    ['[', ']', '7', '\n'],
  ],
];

describe('partsAt', () => {
  it.each(PARTS)('gives the places that a pattern gives, for %s', (_, parts, pattern, letters) => {
    const steps = stepsOf(parts);
    for (const each of textsOf(letters, 6)) {
      for (const from of each === '' ? [0] : [0, 1]) {
        pattern.lastIndex = from;
        const found = pattern.exec(each);
        const places = Object.entries(found?.indices?.groups ?? {}).flatMap(([name, place]) =>
          place ? [[name, { start: place[0], end: place[1] }]] : [],
        );
        expect({ each, from, found: partsAt(steps, each, from, () => true) }).toEqual({
          each,
          from,
          found: found
            ? { end: found.index + found[0].length, places: Object.fromEntries(places) }
            : undefined,
        });
      }
    }
  });

  it('checks each fixed text once at each place, however many ways the lines between could share', () => {
    const line: TextPart = { kind: 'line' };
    const steps = stepsOf([line, text('-'), line, text('-'), line, text('-'), line, text('+')]);
    const checks = [100, 200, 300].map((count) =>
      checksOf(() => partsAt(steps, '-'.repeat(count), 0, () => true)),
    );
    expect(checks).toEqual([100, 200, 300]);
  });
});

describe('startsOf', () => {
  it.each(PARTS)(
    'gives each place that a pattern can start at, for %s',
    (_, parts, pattern, letters) => {
      const steps = stepsOf(parts);
      const toEnd = new RegExp(`${pattern.source}$`, 'y');
      for (const each of textsOf(letters, 6)) {
        const places = Array.from({ length: each.length + 1 }, (__, at) => at);
        const starts = startsOf(steps, each, textEnd(each));
        expect({ each, starts: places.filter(starts.has) }).toEqual({
          each,
          starts: places.filter((at) => {
            toEnd.lastIndex = at;
            return toEnd.test(each);
          }),
        });
      }
    },
  );
});

describe('withBreaksBefore', () => {
  it('gives the places that a pattern gives, where others stand between them', () => {
    const steps = stepsOf([{ kind: 'either', ways: [[text('abb')], [text('b')]] }]);
    const pattern = /\n*(?:abb|b)\n*$/y;
    for (const each of textsOf(['a', 'b', '\n'], 6)) {
      const places = Array.from({ length: each.length + 1 }, (__, at) => at);
      const found = withBreaksBefore(each, startsOf(steps, each, lineBreaksEnd(each)));
      expect({ each, found: places.filter(found.has) }).toEqual({
        each,
        found: places.filter((at) => {
          pattern.lastIndex = at;
          return pattern.test(each);
        }),
      });
    }
  });
});

describe('lateSuffixes', () => {
  /** Late suffixes that a run can hold in more than one way, with the pattern of one of them. */
  const LATE: [string, TextPart[][], string][] = [
    ['two section types with one layout', [[text('-')], [text('-')]], '-'],
    ['suffixes that build each other', [[text('-')], [text('--')]], '-|--'],
    ['a suffix that holds a line break', [[text('-\n-')], [text('-')]], '-\\n-|-'],
    ['a suffix of any text', [[{ kind: 'line' }], [text('-\n-')]], '[^\\n]*?|-\\n-'],
    ['any text around a mark', [[{ kind: 'line' }, text('-')], [text('x\n')]], '[^\\n]*?-|x\\n'],
    ['no suffix', [], '(?!)'],
  ];

  it.each(LATE)('give the places that a pattern gives, for %s', (_, late, source) => {
    const { toEnd, toLast } = lateSuffixes(late);
    const [end, last] = ['\\n*$', '$'].map(
      (after) => new RegExp(`(?:\\n*(?:${source}))*${after}`, 'y'),
    );
    for (const each of textsOf(['-', 'x', '\n'], 7)) {
      const places = Array.from({ length: each.length + 1 }, (__, at) => at);
      const matches = (pattern: RegExp) =>
        places.filter((at) => {
          pattern.lastIndex = at;
          return pattern.test(each);
        });
      expect({
        each,
        end: places.filter(toEnd(each).has),
        first: toEnd(each).first,
        last: places.filter(toLast(each).has),
      }).toEqual({ each, end: matches(end!), first: matches(end!)[0], last: matches(last!) });
    }
  });

  it.each([
    ['two section types on ---', ['---', '---']],
    ['- with --', ['-', '--']],
    ['suffixes that repeat in themselves', ['--', '----', '---']],
  ])('check a run of dashes once at each place, for %s', (_, late) => {
    const { toEnd } = lateSuffixes(late.map((each) => [text(each)]));
    const checks = [120, 240, 360, 12_000].map((count) => [
      checksOf(() => toEnd('-'.repeat(count))),
      checksOf(() => toEnd(`${'-'.repeat(count)}|`)),
    ]);
    const [few, more, most, long] = checks.map(([ends]) => ends!);
    expect(most! - more!).toBe(more! - few!);
    expect(long).toBeLessThanOrEqual(12_000 * 2 * late.length);
    // The run does not end the text, so no dash of it is looked at.
    expect(checks.map(([, inside]) => inside! <= late.length)).toEqual([true, true, true, true]);
  });
});
