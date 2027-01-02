/**
 * The empty lines around the paragraphs that came in a compiled file. A paragraph that comes into an
 * item takes a place among the empty paragraphs that the item has there, and takes the space of the
 * item's plain text. Both can write other empty lines than the file has, so the item's text takes the
 * file's.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompileFormat } from './compile-format.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import type { Stretch } from './stretches.ts';
import { apart, isBeside, isGap } from './paragraph-joins.ts';
import type { SpacedAt } from './paragraph-joins.ts';

/** The empty lines beside a block that came, in the file and in the last compile. */
interface CameLines {
  /** Those that the file has before the block, and after it. None at an end of the file. */
  before: number | undefined;
  after: number | undefined;
  /** Those that the last compile wrote at the place where the block came. */
  was: number | undefined;
  /** Those that it wrote after the stretch, where the block ends its stretch. */
  ended?: number | undefined;
}

/** A block that came, or raw markup that changed, among a stretch's paragraphs. */
interface CameBlock extends CameLines {
  /** Its first paragraph in the stretch. */
  first: number;
  /** How many paragraphs it is. */
  count: number;
}

/** Paragraphs that take the place of a stretch of an item's own. */
export interface PutStretch extends Pick<Stretch, 'first' | 'last'> {
  paragraphs: WrittenParagraph[];
  /** The blocks that came among them. */
  came?: readonly CameBlock[];
  /** Whether they are the lines of raw markup, which stand side by side. */
  isRaw?: boolean;
  /** The line breaks that end the file, where only they stand after the stretch. */
  fileEnd?: FileEnd | undefined;
  /** The empty lines after the stretch, where its changes end it and other text stands after it. */
  linesAfter?: FileEnd | undefined;
}

/** How many line breaks end a file, or how many empty lines stand after a stretch. */
export interface FileEnd {
  /** Those that the last compile wrote. */
  was: number;
  /** Those that the file has. */
  now: number;
}

/** The empty lines that the file has beside the paragraphs that came, by the paragraph. */
export type Gaps = ReadonlyMap<WrittenParagraph, Partial<CameLines>>;

/** The whitespace that ends a text, and that starts one. */
const [ENDS, STARTS] = [/\s*$/, /^\s*/];

/** The empty lines in the whitespace between two blocks. */
const linesIn = (space: string) => Math.max(space.split('\n').length - 2, 0);

/** The empty lines before a place of a text and after another. None where the text ends there. */
function linesAround(text: string, start: number, end: number) {
  const [before, after] = [text.slice(0, start), text.slice(end)];
  const [lead] = ENDS.exec(before)!;
  const [tail] = STARTS.exec(after)!;
  return {
    lead,
    tail,
    before: lead.length === before.length ? undefined : linesIn(lead),
    after: tail.length === after.length ? undefined : linesIn(tail),
  };
}

/** The empty lines at a place of a text. None where the text starts or ends there. */
export function linesAt(text: string, at: number): number | undefined {
  const { before, after, lead, tail } = linesAround(text, at, at);
  return before === undefined || after === undefined ? undefined : linesIn(lead + tail);
}

/**
 * The empty lines after a stretch whose last text came or changed. None where its last text went or
 * stays, or where the text ends there.
 *
 * @param text - The compile at the last commit.
 * @param markdown - The file now.
 * @param stretch - Where the stretch ends in the compile, and its changes.
 */
export function linesAfterAt(
  text: string,
  markdown: string,
  { end, changes }: Pick<Stretch, 'end' | 'changes'>,
): FileEnd | undefined {
  const last = changes.findLast(({ now }) => now !== undefined);
  if (last === undefined) {
    return undefined;
  }
  const from = last.was?.end ?? last.at!;
  const gone = changes.flatMap(({ was: block, now: place }) =>
    place === undefined && block!.start >= from ? [block!] : [],
  );
  const isWhole = [...gone, { start: end, end }].every(
    ({ start }, at) => text.slice(gone[at - 1]?.end ?? from, start).trim() === '',
  );
  const [was, now] = [linesAt(text, end), linesAt(markdown, last.now!.end)];
  return was === undefined || now === undefined || !isWhole ? undefined : { was, now };
}

/** Whether a block is a quote that no list item holds, which writes its mark on the lines of its space. */
const isQuote = (text: string, { start }: BlockPlace): boolean => text[start] === '>';

/**
 * The blocks that came in a stretch, and those that became quotes or that take a form, by the changes that hold them. None
 * where the text around them reads as other paragraphs, so that none can be told to be a block's.
 *
 * @param marked - The compile at the last commit.
 * @param markdown - The file now.
 * @param changes - The stretch's changes.
 * @param paragraphs - How many paragraphs the stretch holds now.
 * @param countOf - How many paragraphs a block of Markdown is.
 * @param ended - How many empty lines the last compile wrote after the stretch.
 * @param textTo - The stretch's text now, up to a place in the compile, with these changes in it.
 * @param takesForm - Whether the stretch was raw markup, and has a form of the project's own now.
 */
export function cameIn(
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  paragraphs: number,
  countOf: (block: string) => number,
  ended: number | undefined,
  textTo: (end: number | undefined, changes: readonly CompiledChange[]) => string,
  takesForm = false,
): CameBlock[] {
  if (countOf(textTo(undefined, changes)) !== paragraphs) {
    return [];
  }
  const came: CameBlock[] = [];
  for (const [index, { now, was, at }] of changes.entries()) {
    const becameQuote =
      now !== undefined &&
      was !== undefined &&
      isQuote(markdown, now) &&
      !isQuote(marked.text, was);
    if (now === undefined || (was !== undefined && !becameQuote && !takesForm)) {
      continue;
    }
    const place = was === undefined ? linesAround(marked.text, at!, at!) : undefined;
    const isEnd = place?.before === undefined || place.after === undefined;
    const { before, after } = linesAround(markdown, now.start, now.end);
    came.push({
      first: countOf(textTo(was?.start ?? at, changes.slice(0, index))),
      count: countOf(markdown.slice(now.start, now.end)),
      before,
      after,
      was: isEnd ? undefined : linesIn(place.lead + place.tail),
      ended,
    });
  }
  return came.filter(({ count }) => count > 0);
}

/** A count of empty lines where it is none, and nothing else. */
const onlyNone = (lines: number | undefined) => (lines === 0 ? lines : undefined);

/**
 * The raw markup that changed in a stretch, with the sides where the file has a line right beside it.
 * On a side with empty lines, it keeps those that the item has.
 *
 * @param markdown - The file now.
 * @param changes - The stretch's changes.
 * @param count - How many paragraphs the stretch holds now.
 */
export function rawIn(
  markdown: string,
  changes: readonly CompiledChange[],
  count: number,
): CameBlock[] {
  // Its blocks are of the kinds that they were, so some of it is in the file.
  const places = changes.flatMap(({ now }) => now ?? []);
  const { before, after } = linesAround(markdown, places[0]!.start, places.at(-1)!.end);
  return [{ first: 0, count, before: onlyNone(before), after: onlyNone(after), was: undefined }];
}

/**
 * A stretch's paragraphs as they were, side by side with the lines that they stood right beside. Each
 * side says so only where the stretch does now, so that the two compare alike.
 *
 * @param text - The compile at the last commit.
 * @param stretch - Where the stretch is in it.
 * @param count - How many paragraphs the stretch held.
 * @param now - How many it holds now, with the blocks that came in it.
 */
export function heldBeside(
  text: string,
  { start, end }: { start: number; end: number },
  count: number,
  now: { count: number; came: readonly CameBlock[] },
): CameBlock[] {
  if (count === 0) {
    return [];
  }
  const held = linesAround(text, start, end);
  const isStart = now.came.some(({ first, before }) => first === 0 && before === 0);
  const isEnd = now.came.some((each) => each.first + each.count === now.count && each.after === 0);
  return [
    {
      first: 0,
      count,
      before: isStart ? onlyNone(held.before) : undefined,
      after: isEnd ? onlyNone(held.after) : undefined,
      was: undefined,
    },
  ];
}

const LAST_BREAKS = /\n*$/;

/** How many line breaks end a text. */
export const lastBreaks = (text: string): number => LAST_BREAKS.exec(text)![0].length;

/**
 * The line breaks that end the file, for a stretch with no text of the file after it.
 *
 * @param text - The compile at the last commit.
 * @param markdown - The file now.
 * @param end - Where the stretch ends in the compile.
 */
export function fileEndAt(text: string, markdown: string, end: number): FileEnd | undefined {
  const was = lastBreaks(text);
  return text.length - was > end
    ? undefined
    : { was: text.length - end, now: lastBreaks(markdown) };
}

/** The empty lines that the file has beside each paragraph that came. */
export function gapsWanted(stretches: readonly PutStretch[]): Gaps {
  const gaps = new Map<WrittenParagraph, Partial<CameLines>>();
  for (const { paragraphs, came = [] } of stretches) {
    for (const { first, count, before, after, was, ended } of came) {
      const block = paragraphs.slice(first, first + count);
      const [start, end] = [block[0]!, block.at(-1)!];
      // Each line of a block came with it, so none is a paragraph that the item held.
      block.forEach((each) => gaps.set(each, { was }));
      gaps.set(start, { before, was });
      gaps.set(end, { ...gaps.get(end), after, was, ended });
    }
  }
  return gaps;
}

/** An empty line of an item, with no space of its own. */
const emptyLine = (): WrittenParagraph => ({ spaceBefore: 0, spaceAfter: 0, text: [] });

/** Two paragraphs with only empty ones between them, by their places. One is none at an end. */
export interface Join {
  above: number | undefined;
  below: number | undefined;
  empties: number[];
}

/** The joins of an item's paragraphs, in order. */
function joinsOf(paragraphs: readonly WrittenParagraph[]): Join[] {
  const joins: Join[] = [{ above: undefined, below: undefined, empties: [] }];
  for (const [at, paragraph] of paragraphs.entries()) {
    const open = joins.at(-1)!;
    if (isGap(paragraph)) {
      open.empties.push(at);
    } else {
      open.below = at;
      joins.push({ above: at, below: undefined, empties: [] });
    }
  }
  return joins;
}

/**
 * The empty lines that a join has to come to, or none where the file doesn't say it. The layout can
 * write lines of its own at an end of the item. There, the lines come to those of the paragraph that
 * was the last one, or the first, with what the file has more or less. `endedIn` is how many the last
 * one wrote, with the empty paragraphs after it.
 */
export function wantedAt(
  { above, below, empties }: Join,
  paragraphs: readonly WrittenParagraph[],
  gaps: Gaps,
  roles: StyleRoles,
  spacedAt: SpacedAt,
  endedIn: number,
): number | undefined {
  const [one, next] = [above, below].map((at) => (at === undefined ? undefined : paragraphs[at]!));
  if (one !== undefined && next !== undefined) {
    const lines = gaps.get(one)?.after ?? gaps.get(next)?.before;
    if (isBeside(one, next, gaps)) {
      // An empty paragraph that stood beside a block that went parts two that the file has together.
      return empties.length === 0 ? undefined : 0;
    }
    return apart(one, next, roles) ? lines : undefined;
  }
  const came = gaps.get((one ?? next)!);
  const lines = one === undefined ? came?.before : came?.after;
  const was = one === undefined ? came?.was : came?.ended;
  if (was === undefined || lines === undefined) {
    return undefined;
  }
  if (next === undefined) {
    return Math.max(endedIn + lines - was, 0);
  }
  const held = paragraphs.findIndex((each) => !isGap(each) && !gaps.has(each));
  return held === -1
    ? undefined
    : spacedAt(held).before + weightOf(empties, spacedAt) + lines - was;
}

/** The line ends that end a style's suffix, and those that start a style's prefix. */
const [SUFFIX_ENDS, PREFIX_STARTS] = [/\n*$/, /^\n*/];

/**
 * The empty lines that the text of two styles writes in a join: each line end that ends the text after
 * the one, and each that starts the text before the other.
 */
function styleLines(
  { above, below, empties }: Join,
  paragraphs: readonly WrittenParagraph[],
  styles: CompileFormat['styles'],
): number {
  if (above === undefined) {
    return 0;
  }
  const one = paragraphs[above]!.style;
  if (below === undefined) {
    return lastBreaks(styles.get(one ?? '')?.suffix ?? '');
  }
  const next = paragraphs[below]!.style;
  if (one === next && empties.length === 0) {
    return 0;
  }
  const [after] = SUFFIX_ENDS.exec(styles.get(one ?? '')?.suffix ?? '')!;
  const [before] = PREFIX_STARTS.exec(styles.get(next ?? '')?.prefix ?? '')!;
  return after.length + before.length;
}

/** The empty lines that empty paragraphs write. */
export const weightOf = (empties: readonly number[], spacedAt: SpacedAt) =>
  empties.reduce((sum, at) => sum + spacedAt(at).before + 1 + spacedAt(at).after, 0);

/**
 * An item's paragraphs with the empty lines that the file has beside those that came: with an empty
 * paragraph for each line that is missing, and without those that are too many, or without the space
 * of the paragraph that came.
 *
 * @param paragraphs - The item's paragraphs, with those that came.
 * @param gaps - The empty lines that the file has beside those that came.
 * @param roles - Which style means what.
 * @param spacedAt - The empty lines that the compile writes for the space of each paragraph.
 * @param styles - The styles of the compile format.
 * @param endedIn - How many empty lines the last paragraph of the item wrote before the change.
 * @returns The same paragraphs where nothing changes.
 */
export function withFileGaps(
  paragraphs: WrittenParagraph[],
  gaps: Gaps,
  roles: StyleRoles,
  spacedAt: SpacedAt,
  styles: CompileFormat['styles'],
  endedIn: number,
): WrittenParagraph[] {
  if (gaps.size === 0) {
    return paragraphs;
  }
  const dropped = new Set<number>();
  const added = new Map<number, number>();
  const tight = new Map<number, Partial<WrittenParagraph>>();
  for (const join of joinsOf(paragraphs)) {
    const wanted = wantedAt(join, paragraphs, gaps, roles, spacedAt, endedIn);
    if (wanted === undefined) {
      continue;
    }
    const { above, below, empties } = join;
    let after = above === undefined ? 0 : spacedAt(above).after;
    let before = below === undefined ? 0 : spacedAt(below).before;
    const around = styleLines(join, paragraphs, styles);
    const kept = [...empties];
    const lines = () => around + after + before + weightOf(kept, spacedAt);
    while (kept.length > 0 && lines() - weightOf(kept.slice(-1), spacedAt) >= wanted) {
      dropped.add(kept.pop()!);
    }
    if (lines() > wanted && after > 0 && gaps.has(paragraphs[above!]!)) {
      after = 0;
      tight.set(above!, { ...tight.get(above!), spaceAfter: 0 });
    }
    if (lines() > wanted && before > 0 && gaps.has(paragraphs[below!]!)) {
      before = 0;
      tight.set(below!, { ...tight.get(below!), spaceBefore: 0 });
    }
    // The compile, or an empty paragraph that it needs, sets two blocks apart by one line.
    const isApart = lines() === 0 && wanted === 1 && above !== undefined && below !== undefined;
    // The compile writes an empty paragraph after a quote as a line of the quote.
    const isQuoted = above !== undefined && paragraphs[above]!.style === roles.quote;
    if (lines() < wanted && !isApart && !isQuoted) {
      added.set(below ?? paragraphs.length, wanted - lines());
    }
  }
  if (dropped.size + added.size + tight.size === 0) {
    return paragraphs;
  }
  const lead = (at: number) => Array.from({ length: added.get(at) ?? 0 }, emptyLine);
  return [
    ...paragraphs.flatMap((paragraph, at) =>
      dropped.has(at)
        ? []
        : [...lead(at), tight.has(at) ? { ...paragraph, ...tight.get(at) } : paragraph],
    ),
    ...lead(paragraphs.length),
  ];
}
