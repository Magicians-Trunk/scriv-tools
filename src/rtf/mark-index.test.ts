import { describe, expect, it } from 'vite-plus/test';
import { numbers } from '../../test/seeded-binders.ts';
import { ofKind } from './bound-marks.ts';
import type { Mark } from './bound-marks.ts';
import { BoundText } from './bound-text.ts';
import { firstPast, marksOf } from './mark-index.ts';

const LENGTH = 30;

/** Marks of three kinds at any places, some empty, some in others, in no order. */
function anyMarks(seed: number): Mark[] {
  const next = numbers(seed);
  return Array.from({ length: next(12) }, (_, at): Mark => {
    const start = next(LENGTH);
    const end = Math.min(LENGTH, start + next(8));
    return [
      (): Mark => ({ kind: 'source', start, end, item: `${at}`, paragraph: at }),
      (): Mark => ({ kind: 'section', start, end, item: `${at}` }),
      (): Mark => ({ kind: 'heading', start, end, heading: `${at}`, part: 'title' }),
    ][next(3)]!();
  });
}

/** Whether a mark holds a part of a place, or the place itself where it is empty. */
const holds = (mark: Mark, start: number, end: number) =>
  start === end ? mark.start <= start && start <= mark.end : mark.start < end && start < mark.end;

describe('marksOf', () => {
  it('gives the marks at a place as a look at every mark does', () => {
    for (let seed = 0; seed < 60; seed += 1) {
      const marks = anyMarks(seed);
      const index = marksOf(new BoundText('x'.repeat(LENGTH), marks));
      for (let start = 0; start <= LENGTH; start += 1) {
        for (const end of [start, start + 1, start + 6]) {
          const place = { start, end };
          expect(index.of('source').touching(place)).toEqual(
            marks.filter(ofKind('source')).filter((mark) => holds(mark, start, end)),
          );
          expect(index.titles.touching(place)).toEqual(
            marks.filter(ofKind('heading')).filter((mark) => holds(mark, start, end)),
          );
          expect(index.all.startingIn(place)).toEqual(
            marks.filter((mark) => start <= mark.start && mark.start < end),
          );
        }
      }
    }
  });

  it('gives the first marker and the first definition of a footnote', () => {
    const marks: Mark[] = [
      { kind: 'note', start: 0, end: 4 },
      { kind: 'note', start: 4, end: 8 },
      { kind: 'definition', start: 8, end: 9, marker: '[^1]' },
      { kind: 'definition', start: 9, end: 10, marker: '[^1]' },
    ];
    const index = marksOf(new BoundText('[^1][^1]ab', marks));
    expect(index.notes.get('[^1]')).toBe(marks[0]);
    expect(index.definitions.get('[^1]')).toBe(marks[2]);
  });

  it('holds one index for each text', () => {
    const text = BoundText.of('one');
    expect(marksOf(text)).toBe(marksOf(text));
    expect(marksOf(text)).not.toBe(marksOf(BoundText.of('one')));
  });
});

describe('firstPast', () => {
  it('finds the first index that is past, or the length where none is', () => {
    expect(firstPast(5, (at) => at >= 3)).toBe(3);
    expect(firstPast(5, () => true)).toBe(0);
    expect(firstPast(5, () => false)).toBe(5);
  });
});
