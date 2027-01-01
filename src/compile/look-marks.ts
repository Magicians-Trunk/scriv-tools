/**
 * The marks of the bold and italics that a style gives text. The compile writes them
 * once the text is final, around each line of a look, with the spaces at its ends outside them. A
 * mark goes after what starts a block of Markdown, such as a heading's hashes or a list marker. The
 * compile reads each line with a CommonMark reader, and writes the marks only where the reader
 * reads the text as bold or italic. Elsewhere it writes none, and warns.
 */
import { blockLines } from '../document/typed-blocks.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { LeftOut } from './left-out.ts';
import { besides, joinedLooks } from './look-joins.ts';
import type { JoinedLook } from './look-joins.ts';
import { markersOf, placedLooks, shownAsTyped } from './look-places.ts';
import type { LineLooks, Stretch } from './look-places.ts';

/** Marks that the compile writes in the text, before the character at `at`. */
export interface Inserted {
  at: number;
  text: string;
  /** Whether it opens a look, or closes one. */
  opens: boolean;
}

/** The marks whose range takes in marks written at its two ends: the places of the compile's parts. */
const WIDENS: ReadonlySet<Mark['kind']> = new Set([
  'source',
  'section',
  'field',
  'item-metadata',
  'list',
  'trimmed',
  'cell',
  'subtitle',
  'definition',
  'format',
  'metadata',
  'metadata-row',
  'line-start',
  'contents',
]);

/** Where each line of a text starts. */
function lineStarts(lines: readonly string[]): number[] {
  const starts: number[] = [];
  let at = 0;
  for (const line of lines) {
    starts.push(at);
    at += line.length + 1;
  }
  return starts;
}

/** The text of one line, with the marks written in it so far, and where an offset of it lands. */
function lineSoFar(text: string, from: number, to: number, inserted: readonly Inserted[]) {
  const own = inserted.filter(({ at }) => at >= from && at <= to).toSorted((a, b) => a.at - b.at);
  let line = '';
  let last = from;
  for (const { at, text: marks } of own) {
    line += text.slice(last, at) + marks;
    last = at;
  }
  line += text.slice(last, to);
  const landed = (offset: number) =>
    offset -
    from +
    own.filter(({ at }) => at <= offset).reduce((sum, { text: marks }) => sum + marks.length, 0);
  return { line, landed };
}

/** Where a mark's end lands, past the marks written at or before it, by whether it widens. */
function moved(
  offset: number,
  inserted: readonly Inserted[],
  side: 'start' | 'end',
  widens: boolean,
): number {
  let at = offset;
  for (const { at: place, text, opens } of inserted) {
    const counts =
      place < offset ||
      (place === offset && (side === 'start' ? !opens || !widens : !opens && widens));
    at += counts ? text.length : 0;
  }
  return at;
}

/** The text with the marks written, and each mark moved past them. */
export function withMarks(bound: BoundText, inserted: readonly Inserted[]): BoundText {
  // The looks come in the order of the text, and so do their marks.
  const ordered = inserted;
  let text = '';
  let last = 0;
  const written: Mark[] = [];
  for (const { at, text: marks } of ordered) {
    text += bound.text.slice(last, at);
    written.push({ kind: 'look-marker', start: text.length, end: text.length + marks.length });
    text += marks;
    last = at;
  }
  text += bound.text.slice(last);
  const marks = bound.marks.flatMap((mark): Mark[] => {
    if (mark.kind === 'look') {
      return [];
    }
    const widens = WIDENS.has(mark.kind) || mark.start === mark.end;
    const start = moved(mark.start, ordered, 'start', widens);
    const end = mark.start === mark.end ? start : moved(mark.end, ordered, 'end', widens);
    return [{ ...mark, start, end }];
  });
  return new BoundText(text, [...marks, ...written]);
}

/** Each line's part of some looks: the line, and their range in it. */
function lineParts(look: JoinedLook, starts: readonly number[], lines: readonly string[]) {
  return starts.flatMap((from, line) => {
    const to = from + lines[line]!.length;
    const start = Math.max(look.start, from);
    const end = Math.min(look.end, to);
    return start < end ? [{ line, from, to, start, end }] : [];
  });
}

/** A line of the text, and the part of it that some looks have. */
type LinePart = ReturnType<typeof lineParts>[number];

/** The looks on one line, by their places in the line with the marks written so far. */
function lineLooks(
  bound: BoundText,
  { parts, marker }: JoinedLook,
  { start, end }: LinePart,
  landed: (offset: number) => number,
): LineLooks {
  // No marks stand inside the looks yet, so all their places move as their start does.
  const by = landed(start) - start;
  const here = parts
    .map((part) => ({ ...part, start: Math.max(part.start, start), end: Math.min(part.end, end) }))
    .filter((part) => part.start < part.end);
  const placed = (stretches: readonly Stretch[]) =>
    stretches.map((each) => ({ start: each.start + by, end: each.end + by }));
  const more = here
    .map((part) => ({ ...part, marker: besides(part.marker, marker) }))
    .filter((part) => part.marker !== '');
  return {
    start: start + by,
    end: end + by,
    marker,
    inner: joinedLooks(bound, more).map((each) => ({
      start: each.start + by,
      end: each.end + by,
      marker: each.marker,
    })),
    opens: placed(here.filter(({ side }) => side === 'open')),
    closes: placed(here.filter(({ side }) => side === 'close')),
    texts: placed(here.filter(({ side }) => side === undefined)),
  };
}

/** The marks of some looks on their part of one line, or none where a reader would not read them. */
function lineMarks(
  bound: BoundText,
  looks: JoinedLook,
  part: LinePart,
  isBlock: boolean,
  inserted: readonly Inserted[],
): Inserted[] | undefined {
  const { line, landed } = lineSoFar(bound.text, part.from, part.to, inserted);
  const own = lineLooks(bound, looks, part, landed);
  const stretches = placedLooks(line, own, isBlock);
  return (
    stretches &&
    markersOf(stretches).map(({ at, marker, opens }) => ({
      at: part.start + at - own.start,
      text: marker,
      opens,
    }))
  );
}

/** The text's own looks on a line, each in marks of its own, without what its styles write. */
const textsAlone = ({ parts }: JoinedLook, part: LinePart) =>
  parts.length === 1
    ? []
    : parts.flatMap((look) => {
        const start = Math.max(look.start, part.start);
        const end = Math.min(look.end, part.end);
        const alone = { start, end, marker: look.marker, parts: [look] };
        return look.side === undefined && start < end
          ? [{ looks: alone, part: { ...part, start, end } }]
          : [];
      });

/**
 * Writes the marks of each look in the text, where a reader reads them, and warns of each look
 * whose marks it leaves out. Where a reader would not read them around what a style writes at the
 * ends of its text too, they go around the text alone. A line that holds only what a style writes
 * there takes none, since marks would change what the line means, and neither does code or HTML.
 *
 * @param bound - The text, final but for its looks.
 * @param leftOut - Takes each setting whose look the compile writes no marks for.
 * @returns The text with the marks, each a `look-marker` mark, and with no look left.
 */
export function writeLooks(bound: BoundText, leftOut?: LeftOut): BoundText {
  const joined = joinedLooks(bound);
  if (joined.length === 0) {
    return bound;
  }
  const lines = bound.text.split('\n');
  const starts = lineStarts(lines);
  const blocks = blockLines(lines);
  const typed = shownAsTyped(bound.text);
  const inserted: Inserted[] = [];
  for (const looks of joined) {
    for (const part of lineParts(looks, starts, lines)) {
      const isTyped = typed.some(({ start, end }) => part.start < end && part.end > start);
      const isBlock = blocks.has(part.line);
      const marks = isTyped ? undefined : lineMarks(bound, looks, part, isBlock, inserted);
      if (marks) {
        inserted.push(...marks);
        continue;
      }
      for (const look of looks.parts) {
        if (look.start < part.end && look.end > part.start) {
          leftOut?.add(look.setting, look.holder);
        }
      }
      for (const alone of isTyped ? [] : textsAlone(looks, part)) {
        inserted.push(...(lineMarks(bound, alone.looks, alone.part, isBlock, inserted) ?? []));
      }
    }
  }
  return withMarks(bound, inserted);
}
