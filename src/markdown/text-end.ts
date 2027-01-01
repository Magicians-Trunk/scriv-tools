/**
 * The empty last lines of a text, as a person types its Markdown. They show as the line breaks after the
 * last words, so those say how many there are. Any other empty paragraph shows nothing, and the form
 * keeps it where it was.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { MarkdownRead } from './markdown-parts.ts';
import { shownPlaces } from './shown-places.ts';
import type { StyleRoles } from './style-mapping.ts';

/** The line breaks that Markdown has for an empty line, and that it has between two blocks. */
const BREAKS = 2;

const EMPTY: WrittenParagraph = { text: [] };

/** How many empty lines some Markdown between two places comes to. */
const linesIn = ({ markdown }: MarkdownRead, start: number, end: number): number =>
  Math.floor((markdown.slice(start, end).split('\n').length - 1) / BREAKS);

/** The parts that stand for paragraphs, which a definition of a note or a link does not. */
const wordsOf = ({ parts }: MarkdownRead) => parts.filter(({ read }) => read.defines === undefined);

/** Where the words of some Markdown end. */
const endOf = (read: MarkdownRead): number => wordsOf(read).at(-1)?.end ?? 0;

/** How many empty lines stand after the words of some Markdown. */
function linesAfter(read: MarkdownRead): number {
  const end = endOf(read);
  const next = read.parts.find(({ start }) => start >= end && end > 0);
  const lines = linesIn(read, end, next?.start ?? read.markdown.length);
  if (next) {
    return Math.max(0, lines - 1);
  }
  // With no words, the first empty line has no line break before it.
  return end === 0 && lines > 0 ? lines + 1 : lines;
}

/** Paragraphs with their empty last lines apart. */
export interface TextEnd {
  body: WrittenParagraph[];
  ends: WrittenParagraph[];
}

/** Sets the empty last lines of a text apart, but for one that Markdown shows as a line of code. */
export function endApart(paragraphs: readonly WrittenParagraph[], roles: StyleRoles): TextEnd {
  const shown = new Set(shownPlaces(paragraphs, roles));
  const last = paragraphs.findLastIndex(
    ({ text, list, cell }, at) => text.length > 0 || list || cell || shown.has(at),
  );
  return { body: paragraphs.slice(0, last + 1), ends: paragraphs.slice(last + 1) };
}

/** What the Markdown says of the empty last lines. */
interface EndRead {
  /** How many of them stand before words that the person typed after the text. */
  before: number;
  /** How many of them stand at the end now. */
  after: number;
  /** Whether the person typed after the text, and changed nothing of it. */
  isAfter: boolean;
}

/** What Markdown says of the empty last lines of the text that the person typed it over. */
export function endRead(read: MarkdownRead, shown: MarkdownRead): EndRead {
  const words = shown.markdown.slice(0, endOf(shown));
  const next = wordsOf(read).find(({ start }) => start >= words.length);
  const isAfter = next !== undefined && read.markdown.startsWith(words);
  const lines = isAfter ? linesIn(read, words.length, next.start) : 0;
  const before = Math.max(0, lines - (words === '' ? 0 : 1));
  return { before, after: linesAfter(read), isAfter };
}

/**
 * A text with its empty last lines as the Markdown has them. Words that the person typed in one take its
 * style.
 *
 * @param made - The paragraphs that the Markdown reads as, with no empty last line.
 * @param was - The text that the person typed over.
 * @param read - What the Markdown says of the lines.
 */
export function withEnds(
  made: readonly WrittenParagraph[],
  { body, ends }: TextEnd,
  { before, after, isAfter }: EndRead,
): WrittenParagraph[] {
  const kept = after === 0 ? [] : ends.slice(-after);
  const last = [...Array.from({ length: after - kept.length }, () => EMPTY), ...kept];
  if (!isAfter) {
    return [...made, ...last];
  }
  const between = ends.slice(0, before);
  const filled = ends.slice(between.length, ends.length - kept.length);
  const typed = made.slice(body.length).map((paragraph, at): WrittenParagraph => {
    const style = filled[at]?.style;
    const isPlain = !paragraph.style && !paragraph.list && !paragraph.cell && !paragraph.level;
    return style !== undefined && isPlain ? { ...paragraph, style } : paragraph;
  });
  return [...made.slice(0, body.length), ...between, ...typed, ...last];
}
