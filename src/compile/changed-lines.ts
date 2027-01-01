/**
 * The lines that changed in a paragraph of a compiled file, where the format writes each paragraph on
 * its own line. Markdown reads such lines as one block, so a change to one would else bring back every
 * paragraph beside it.
 */
import type { Blockquote, Html, Paragraph, RootContent } from 'mdast';
import { bestPairs } from '../compare/align.ts';
import { linePlaces, quoteParts } from '../markdown/own-lines.ts';
import { spanOf } from '../markdown/typed-places.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { runPlaces } from './styles-back.ts';
import type { StylesBack } from './styles-back.ts';

/** Lines beside each other that changed, went or came. */
export interface ChangedLines {
  /** Where they were in the compiled text. None for lines that came. */
  was?: BlockPlace;
  /** Where they are in the changed file. None for lines that went. */
  now?: BlockPlace;
  /** Where lines that came go in the compiled text: past the line before them, or where the block starts. */
  at: number;
}

/** A text with a block of it. */
export interface TextBlock {
  text: string;
  node: RootContent;
}

const isWords = (node: RootContent): node is Paragraph | Blockquote =>
  node.type === 'paragraph' || node.type === 'blockquote';

/**
 * The lines of a block, where each is a paragraph of its own. The lines of a style's run stay
 * together, and so do those from `joined` on.
 */
function linesOf(
  text: string,
  node: Paragraph | Blockquote,
  styles: StylesBack,
  joined: ReadonlySet<number> = new Set(),
): BlockPlace[] {
  // The parts of a quote hold the lines of its style already.
  return node.type === 'blockquote'
    ? quoteParts(text, node)
    : withRunsJoined(text, linePlaces(text, node), styles, joined);
}

/** Lines with those of a style's run as one place, and those from `joined` on as well. */
function withRunsJoined(
  text: string,
  lines: readonly BlockPlace[],
  styles: StylesBack,
  joined: ReadonlySet<number> = new Set(),
): BlockPlace[] {
  if (lines.length === 0) {
    return [];
  }
  const { start } = lines[0]!;
  const found = runPlaces(text.slice(start, lines.at(-1)!.end), styles);
  const runs = found.map((run) => ({ start: run.start + start, end: run.end + start }));
  const places: BlockPlace[] = [];
  for (const { start: from, end } of lines) {
    const isJoined = joined.has(from) || runs.some((run) => run.start < from && from < run.end);
    if (places.length > 0 && isJoined) {
      places.at(-1)!.end = end;
    } else {
      places.push({ start: from, end });
    }
  }
  return places;
}

const textAt = (text: string, { start, end }: BlockPlace) => text.slice(start, end);

/** The place from the first of some lines to the last, or none with no line. */
const spanning = (lines: readonly BlockPlace[]): BlockPlace | undefined =>
  lines.length === 0 ? undefined : { start: lines[0]!.start, end: lines.at(-1)!.end };

/** Each line of a text between two places. */
function physicalLines(text: string, { start, end }: BlockPlace): BlockPlace[] {
  const lines: BlockPlace[] = [];
  let from = start;
  for (const line of text.slice(start, end).split('\n')) {
    lines.push({ start: from, end: from + line.length });
    from += line.length + 1;
  }
  return lines;
}

/** The lines of a text that stay in the other one, in pairs by their places in the lists. */
const staying = (
  old: { text: string; lines: readonly BlockPlace[] },
  now: { text: string; lines: readonly BlockPlace[] },
) =>
  bestPairs(old.lines.length, now.lines.length, (one, other) =>
    textAt(old.text, old.lines[one]!) === textAt(now.text, now.lines[other]!) ? 1 : undefined,
  );

/**
 * The line that starts the part of the changed text whose first line was `at`. None where a line came
 * beside the start, since it can be of the part before or of the one after.
 */
function startNow(at: number, stay: readonly [number, number][], count: BlockCounts) {
  const [i, j] = stay.findLast(([old]) => old < at) ?? [-1, -1];
  const [i2, j2] = stay.find(([old]) => old >= at) ?? [count.old, count.now];
  if (j2 - j > i2 - i) {
    return undefined;
  }
  if (i === at - 1) {
    return j + 1;
  }
  return i2 === at ? j2 : undefined;
}

/** How many lines a block has in each text. */
interface BlockCounts {
  old: number;
  now: number;
}

/** Whether a place in the compiled text starts in raw markup. */
function rawAt({ marks }: BoundText): (place: BlockPlace) => boolean {
  const raw = marks.filter(ofKind('source')).filter(({ isRaw }) => isRaw);
  return ({ start }) => raw.some((source) => source.start <= start && start <= source.end);
}

/** The spaces before a block that Markdown leaves out. Four make the text a block of code. */
const INDENT = /^ {1,3}(?! )/;

/**
 * Whether two blocks are the same, or differ only in the spaces before the first line. These mean
 * nothing in Markdown, so they are a change only to raw markup and to HTML, which hold them as they
 * stand.
 *
 * @param compiled - The last compile's output.
 * @param node - The block in it.
 * @param was - The block's text there.
 * @param now - Its text in the changed file.
 */
export const isSameBlock = (
  compiled: BoundText,
  node: RootContent,
  was: string,
  now: string,
): boolean =>
  was === now ||
  (was.replace(INDENT, '') === now.replace(INDENT, '') &&
    node.type !== 'html' &&
    !rawAt(compiled)(spanOf(node)));

/**
 * The parts of an HTML block in both texts: its raw markup, and the lines after it, which Markdown
 * reads as HTML too. None where all of it is raw markup, or where a part's start can't be told.
 */
function htmlParts(
  compiled: BoundText,
  node: Html,
  now: { text: string; node: Html },
  styles: StylesBack,
  joined: ReadonlySet<number>,
): [old: BlockPlace[], now: BlockPlace[]] | undefined {
  const old = physicalLines(compiled.text, spanOf(node));
  const said = physicalLines(now.text, spanOf(now.node));
  const isRaw = rawAt(compiled);
  const firsts = old.flatMap((line, at) =>
    at === 0 || isRaw(line) !== isRaw(old[at - 1]!) ? [at] : [],
  );
  if (firsts.length === 1) {
    return undefined;
  }
  const stay = staying({ text: compiled.text, lines: old }, { text: now.text, lines: said });
  const count = { old: old.length, now: said.length };
  const starts = firsts.map((at) => (at === 0 ? 0 : startNow(at, stay, count)));
  const parts: [BlockPlace[], BlockPlace[]] = [[], []];
  for (const [part, first] of firsts.entries()) {
    const [from, to = said.length] = [starts[part], starts[part + 1]];
    if (from === undefined) {
      return undefined;
    }
    const [went, came] = [old.slice(first, firsts[part + 1]), said.slice(from, to)];
    if (isRaw(old[first]!)) {
      parts[0].push(spanning(went)!);
      parts[1].push(...[spanning(came)].filter((place) => place !== undefined));
    } else {
      parts[0].push(...withRunsJoined(compiled.text, went, styles, joined));
      parts[1].push(...withRunsJoined(now.text, came, styles));
    }
  }
  return parts;
}

const isBlockOfWords = (node: RootContent | undefined) => node !== undefined && isWords(node);

/** The blocks right beside a pair of blocks, where only one of the texts has them. */
export interface BesideBlocks {
  before: RootContent | undefined;
  after: RootContent | undefined;
}

/**
 * Whether the first or last lines of a paragraph, or of a quote with lines below it, can be in a block
 * beside the one that it became. An empty line that came parts the lines in blocks, and one that went
 * joins them.
 *
 * @param from - The paragraph or the quote in one text.
 * @param became - The block that it is in the other text.
 * @param beside - The blocks of the other text right beside that one.
 */
export function isPartedIn(from: TextBlock, became: TextBlock, beside: BesideBlocks): boolean {
  if (!isWords(from.node)) {
    return false;
  }
  const texts = ({ text, node }: TextBlock) =>
    physicalLines(text, spanOf(node)).map((line) => textAt(text, line));
  const kept = new Set(texts(became));
  const lines = texts(from);
  return (
    (isBlockOfWords(beside.before) && !kept.has(lines[0]!)) ||
    (isBlockOfWords(beside.after) && !kept.has(lines.at(-1)!))
  );
}

/** The lines of a block in both texts, or none where they are no paragraphs of their own. */
function partsIn(
  compiled: BoundText,
  node: RootContent,
  now: TextBlock,
  styles: StylesBack,
  joined: ReadonlySet<number>,
): [old: BlockPlace[], now: BlockPlace[]] | undefined {
  if (isWords(node) && isWords(now.node)) {
    return [linesOf(compiled.text, node, styles, joined), linesOf(now.text, now.node, styles)];
  }
  return node.type === 'html' && now.node.type === 'html'
    ? htmlParts(compiled, node, { text: now.text, node: now.node }, styles, joined)
    : undefined;
}

/**
 * The lines that changed in a block that is there in both texts, each run of them between two lines
 * that stay. None where the block is one line, or where no line of it stays.
 *
 * @param compiled - The compiled text, with its marks.
 * @param node - The block in the compiled text.
 * @param now - The block in the changed file.
 * @param styles - The format's styles that run back.
 */
export function changedLines(
  compiled: BoundText,
  node: RootContent,
  now: TextBlock,
  styles: StylesBack,
): ChangedLines[] | undefined {
  if (!styles.ownLines) {
    return undefined;
  }
  const runsIn = compiled.marks.filter(ofKind('source')).filter((source) => source.runsIn);
  const joined = new Set(runsIn.map(({ start }) => start));
  const parts = partsIn(compiled, node, now, styles, joined);
  // A block of one line has no line beside the change to leave out of it.
  if (parts === undefined || parts[0].length === 1) {
    return undefined;
  }
  const [old, said] = parts;
  const stay = staying({ text: compiled.text, lines: old }, { text: now.text, lines: said });
  if (stay.length === 0) {
    return undefined;
  }
  const found: ChangedLines[] = [];
  let [i, j] = [0, 0];
  for (const [i2, j2] of [...stay, [old.length, said.length] as const]) {
    const [went, came] = [spanning(old.slice(i, i2)), spanning(said.slice(j, j2))];
    if (went !== undefined || came !== undefined) {
      found.push({
        ...(went && { was: went }),
        ...(came && { now: came }),
        at: old[i - 1]?.end ?? old[0]!.start,
      });
    }
    [i, j] = [i2 + 1, j2 + 1];
  }
  return found;
}
