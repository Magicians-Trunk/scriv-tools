/** The looks that are in one pair of marks: a text's, and those of what its styles write beside it. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { Look } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';

/** Looks in one pair of marks. */
export interface JoinedLook {
  start: number;
  end: number;
  /** The marks that go around them all. */
  marker: string;
  /** The looks, in their order. Each can have more marks than those around them all. */
  parts: Look[];
}

/** The marks of bold and italics together, which hold those of each. */
const BOTH = '***';

/** The marks that a look has besides others: `*` of `***` besides `**`. */
export const besides = (marker: string, others: string): string => marker.slice(others.length);

/** Whether two looks touch, or have only spaces between them on one line. */
const isBeside = (bound: BoundText, end: number, start: number) =>
  /^[^\S\n]*$/.test(bound.text.slice(end, start));

/**
 * The marks that can go around some looks and the one after them, if any. A style's prefix or suffix
 * is in one pair with the text next to it, where one of the two can have more marks. Other looks are in one pair
 * where they touch and have the same marks.
 */
function sharedMarker(bound: BoundText, last: JoinedLook, look: Look): string | undefined {
  const opens = last.parts.at(-1)!.side === 'open';
  const closes = look.side === 'close';
  if (last.marker === look.marker) {
    const isOne =
      last.end === look.start || ((opens || closes) && isBeside(bound, last.end, look.start));
    return isOne ? look.marker : undefined;
  }
  const [less, more] = [last.marker, look.marker].toSorted((a, b) => a.length - b.length);
  const isOne = (opens || closes) && more === BOTH && isBeside(bound, last.end, look.start);
  return isOne ? less : undefined;
}

/** The looks of a text in its order, those in one pair of marks together. */
export function joinedLooks(bound: BoundText, looks = bound.marks.filter(ofKind('look'))) {
  const joined: JoinedLook[] = [];
  for (const look of looks.toSorted((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    const marker = last && sharedMarker(bound, last, look);
    if (last && marker !== undefined) {
      last.parts.push(look);
      last.end = look.end;
      last.marker = marker;
    } else {
      joined.push({ start: look.start, end: look.end, marker: look.marker, parts: [look] });
    }
  }
  return joined;
}
