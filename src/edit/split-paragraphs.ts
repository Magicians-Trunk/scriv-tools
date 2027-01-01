/**
 * The paragraphs that a version of a document split, as Return splits them. The comparison of two
 * texts has no word for that: it says that the paragraph lost its end, and that another one came after
 * it. This reads the parts as the one paragraph that they were.
 */
import { wordRuns } from '../compare/align.ts';
import { lineUp } from '../compare/document-compare.ts';
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import { plainText } from '../compare/text-compare.ts';
import type { Inline, ReadParagraph } from './edit-pieces.ts';
import type { Paired } from './typed-edits.ts';

/** A paragraph of ours: its place, and its text. */
export interface Part {
  place: number;
  text: Inline[];
}

/** A paragraph of the base that ours has in parts. */
export interface Split {
  /** The paragraph, as the base has it. */
  was: ReadParagraph;
  /** Its text in theirs. */
  beside: string;
  /** Its parts in ours, in order. */
  parts: Part[];
}

/** The paragraphs that came and changed between two versions, in order. */
export const linesOf = (was: ParagraphFace[], now: ParagraphFace[], beside?: ParagraphFace[]) =>
  lineUp(
    was,
    now,
    (old, next): Paired => ({ kind: 'changed', was: old.read, now: next.read }),
    beside,
  );

export type Lines = ReturnType<typeof linesOf>;

export const textOf = ({ text }: Part) => text;

const textIn = (parts: Part[]) => plainText(parts.flatMap(textOf));

const SIDES = ['before', 'after'] as const;

/** The side of a paragraph that its other parts are on. */
type Side = (typeof SIDES)[number];

const lengthOf = (words: string[]) => words.join('').length;

/**
 * How a whole paragraph holds the words of some parts, in characters: how much of it they have, and
 * how much of it is missing on that side, where the parts stop right at it.
 */
function fitOf(whole: string, text: string, side: Side) {
  const { was, now, runs } = wordRuns(whole, text);
  const held = runs.reduce((sum, { a, length }) => sum + lengthOf(was.slice(a, a + length)), 0);
  const run = side === 'before' ? runs[0] : runs.at(-1);
  if (!run || (side === 'before' ? run.b > 0 : run.b + run.length < now.length)) {
    return { held, missing: 0 };
  }
  const missing = side === 'before' ? was.slice(0, run.a) : was.slice(run.a + run.length);
  return { held, missing: lengthOf(missing) };
}

/** How much of a paragraph's words a text holds, in characters. */
const heldBy = (whole: string, text: string) => fitOf(whole, text, 'before').held;

/**
 * Whether a paragraph's new text keeps less than half of the words of either one. It is another
 * paragraph then, in the place of the one that went, however the comparison lines them up.
 */
export function isRewritten(line: Lines[number]): boolean {
  if (line.kind !== 'changed') {
    return false;
  }
  const { was, now, runs } = wordRuns(plainText(line.was.text), plainText(line.now.text));
  const held = runs.reduce((sum, { a, length }) => sum + lengthOf(was.slice(a, a + length)), 0);
  return held * 2 < Math.min(lengthOf(was), lengthOf(now));
}

/**
 * Whether a paragraph beside some parts of a whole one is a part of it too, as Return splits it. It
 * has words that the parts lack: most of its own words, or most of those missing on its side.
 */
function isPart(whole: string, parts: Part[], other: Part, side: Side): boolean {
  const { held, missing } = fitOf(whole, textIn(parts), side);
  // A Return between two words can take the place of the space between them, or stand inside a word.
  const texts = joinedOn(parts, other, side).map((part) => textIn([part]));
  const gain = Math.max(...['', ' '].map((by) => heldBy(whole, texts.join(by)))) - held;
  const { was: own } = wordRuns(textIn([other]), '');
  return gain > 0 && (gain * 2 >= lengthOf(own) || (missing > 0 && gain * 2 >= missing));
}

const joinedOn = (parts: Part[], other: Part, side: Side) =>
  side === 'before' ? [other, ...parts] : [...parts, other];

/** Whether a line is of a paragraph that came or went. */
export const isGap = (line: Lines[number] | undefined) =>
  line?.kind === 'added' || line?.kind === 'removed';

/** Whether a line is of a blank paragraph that both versions have. */
export const isBlank = (line: Lines[number] | undefined) =>
  line?.kind === 'same' && plainText(line.was.text) === '';

/**
 * The paragraphs that came beside a line, from the nearest on. A blank paragraph does not end them, as
 * it reads the same as one that Return put there. Nor does one that `isLoose` says lines up with a
 * paragraph of the base by a few words alone.
 */
function cameBeside(
  lines: Lines,
  at: number,
  side: Side,
  isLoose: (line: Lines[number]) => boolean,
): Part[] {
  const by = side === 'before' ? -1 : 1;
  const came: Part[] = [];
  for (let next = at + by; lines[next]; next += by) {
    const line = lines[next]!;
    const loose = isLoose(line);
    if (!isGap(line) && !isBlank(line) && !loose) {
      break;
    }
    if (line.kind === 'added' || (loose && 'now' in line)) {
      came.push({ place: line.now.paragraph, text: line.now.text });
    }
  }
  return came;
}

/**
 * The parts of a paragraph, from one of them on, among the paragraphs on each side of it, from the
 * nearest on. `wholes` is the paragraph's text in each version that can have it whole.
 */
export function partsFrom(
  wholes: string[],
  part: Part,
  others: Record<Side, readonly Part[]>,
): Part[] {
  let parts = [part];
  for (const side of SIDES) {
    for (const other of others[side]) {
      if (wholes.some((whole) => isPart(whole, parts, other, side))) {
        parts = joinedOn(parts, other, side);
      }
    }
  }
  return parts;
}

/** Each paragraph of the base that ours has in parts, by the lines of both versions. */
export function splitsIn(lines: Lines, others: Lines): Split[] {
  const changed = new Map(
    others.flatMap((line): [number, string][] =>
      line.kind === 'changed' && !isRewritten(line)
        ? [[line.was.paragraph, plainText(line.now.text)]]
        : [],
    ),
  );
  const gone = new Set(
    others.flatMap((line) => (line.kind === 'removed' ? [line.was.paragraph] : [])),
  );
  const cells = new Set(
    lines.flatMap((line) => ('now' in line && line.now.cell ? [line.now.paragraph] : [])),
  );
  const splits: Split[] = [];
  for (const [at, line] of lines.entries()) {
    if (line.kind === 'added' || line.kind === 'removed') {
      continue;
    }
    const { was, now } = line;
    // Return never takes a part of a paragraph into a table, or out of one.
    if (!was.cell !== !now.cell) {
      continue;
    }
    const whole = plainText(was.text);
    const beside = changed.get(was.paragraph) ?? whole;
    const isNear = ({ place }: Part) => !cells.has(place) === !was.cell;
    // Theirs took that paragraph away, and what ours has there has more of this one's words.
    const isLoose = (other: Lines[number]) =>
      other.kind === 'changed' &&
      gone.has(other.was.paragraph) &&
      heldBy(beside, plainText(other.now.text)) >
        heldBy(plainText(other.was.text), plainText(other.now.text));
    const taken = splits.at(-1)?.parts.at(-1)?.place ?? -1;
    const parts = partsFrom(
      [whole, beside],
      { place: now.paragraph, text: now.text },
      {
        before: cameBeside(lines, at, 'before', isLoose).filter(
          (part) => part.place > taken && isNear(part),
        ),
        after: cameBeside(lines, at, 'after', isLoose).filter(isNear),
      },
    );
    if (parts.length > 1) {
      splits.push({ was, beside, parts });
    }
  }
  return splits;
}
