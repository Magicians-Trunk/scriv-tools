/** The text of a range without the marks of looks, and without the case that a layout gives it. */
import type { BoundText } from './bound-text.ts';
import { marksOf } from './mark-index.ts';

/** The text from `start` to `end`, with each of `puts`, in order, in the place of its range. */
function textWith(
  bound: BoundText,
  { start, end }: { start: number; end: number },
  puts: readonly { start: number; end: number; was: string }[],
): string {
  let text = '';
  let last = start;
  for (const put of puts) {
    text += `${bound.text.slice(last, put.start)}${put.was}`;
    last = put.end;
  }
  return text + bound.text.slice(last, end);
}

/** The text from `start` to `end`, without the marks that the compile wrote for looks. */
export const unmarkedText = (bound: BoundText, start: number, end: number): string =>
  textWith(
    bound,
    { start, end },
    marksOf(bound)
      .of('look-marker')
      .startingIn({ start, end })
      .toSorted((a, b) => a.start - b.start)
      .map((marker) => ({ ...marker, was: '' })),
  );

/** The text from `start` to `end`, before the case that a layout gives it. */
export const uncasedText = (bound: BoundText, start: number, end: number): string =>
  textWith(
    bound,
    { start, end },
    marksOf(bound)
      .of('cased')
      .startingIn({ start, end })
      .toSorted((a, b) => a.start - b.start),
  );
