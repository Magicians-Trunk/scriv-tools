/**
 * The runs of paragraphs in one style, read from the whole text of a file. A paragraph style writes
 * its prefix once, before the first paragraph of a run, and its suffix once, after the last. It
 * writes its paragraph prefix and suffix around each paragraph. So a paragraph after the first
 * starts with the paragraph prefix alone, and only the paragraphs before it say whose it is.
 */
import type { Heading, Paragraph, RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import { rowsBack, textStepsBack } from '../compile/text-steps-back.ts';
import type { ClassifyReading, FileReading } from './classify-constructs.ts';
import { isInMarks } from './classify-steps.ts';
import type { Opening } from './classify-steps.ts';
import { lineOf, lineStart, placeOf } from './inline-constructs.ts';
import { placeAtBack, placesBack } from './places-back.ts';
import { styleByRules } from './prefix-styles.ts';

/** A paragraph or heading of a file, which can take a paragraph style. */
export type Words = Paragraph | Heading;

/** What a paragraph after the first of a run has around its text. */
interface RunPart {
  /** The style, with the text that it writes before and after this paragraph. */
  opening: Opening;
  /** Whether the run started in a paragraph before this one. */
  continues: boolean;
}

/** The paragraphs of a run, by their nodes. */
export type StyleRuns = ReadonlyMap<RootContent, RunPart>;

/**
 * The opening that a line run back starts with, the longest first. One with the marks of bold or
 * italics counts only where all of the line's own text is in them, as in each line of the style.
 */
export const openingAt = ({ openings }: ClassifyReading, back: string): Opening | undefined =>
  openings.find((opening) =>
    opening.marker === undefined ? back.startsWith(opening.text) : isInMarks(back, opening),
  );

/** Whether the compile writes an empty line around each paragraph of a style, by the format's own space. */
export function spacesStyle({ paragraphSpacing, styles }: CompileFormat, style: string): boolean {
  const { spaceBefore = 0, spaceAfter = 0 } = styles.get(style)?.spacing ?? {};
  return paragraphSpacing && spaceBefore + spaceAfter > 0;
}

/** Whether a style writes other text before the first paragraph of a run, or text after the last. */
export const writesOnce = ({ text, line, closing, lineEnd }: Opening) =>
  text !== line || closing !== lineEnd;

/** Whether the paragraphs of a run show by such text, which has no marks of bold or italics. */
const spansParagraphs = (opening: Opening) => opening.marker === undefined && writesOnce(opening);

/**
 * Whether the text that the style writes after a run is more than it writes after each paragraph, and
 * shows. Line breaks alone look like the space between two paragraphs, so they end no run.
 */
const closesRun = ({ closing, lineEnd }: Opening) => closing !== lineEnd && closing.trim() !== '';

/**
 * The paragraphs of a node, or none where the node ends a run, as code and a table do. A quote or a
 * list that a project has a place for holds paragraphs alone.
 */
function wordsOf(node: RootContent): Words[] | undefined {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      return [node];
    case 'blockquote':
    case 'list':
    case 'listItem':
      return node.children.flatMap((each) => wordsOf(each)!);
    default:
      return undefined;
  }
}

/**
 * Whether a line in the run of one style starts a style by its text, the longer of the two. A line
 * that starts with no text of the run is in the style whose text it starts with.
 */
const startsOther = (inRun: Opening, other: Opening, back: string): boolean =>
  other.marker === undefined &&
  (other.text.length > inRun.line.length || !back.startsWith(inRun.line));

/** The mark of a quote with no space after it, which Markdown reads as the mark with one. */
const TIGHT_QUOTE = /^>(?=\S)/;

/** A line of a quote with the space after its mark, as a quote's style writes it. */
export const withQuoteSpace = (line: string): string => line.replace(TIGHT_QUOTE, '> ');

/** A paragraph of a file, with its text run back, and the item that it is in. */
interface Line {
  node: Words;
  back: string;
  /** How many characters the text run back has at its start that the file leaves out. */
  added: number;
  item: number;
  /** The top-level block that it is in. */
  block: RootContent;
}

/**
 * Whether a line is a quote of its own after the run: an empty line parts it from the text before. In
 * a run, each line of a quote is in one quote.
 */
const isOwnQuote = (one: Line, next: Line): boolean =>
  one.block !== next.block && next.block.type === 'blockquote';

/**
 * How many lines after the first one, which starts a run, are in the run. Without a text of its own
 * after the last paragraph, a run goes on over each line with the style's paragraph prefix, up to
 * one that starts a style by a longer text. With such a text, it goes on to the line that ends with
 * it, and where no line does, no other line is in it.
 */
function restOfRun(reading: ClassifyReading, opening: Opening, lines: readonly Line[]): number {
  const closes = closesRun(opening);
  if ((closes && lines[0]!.back.endsWith(opening.closing)) || (!closes && opening.line === '')) {
    return 0;
  }
  for (let at = 1; at < lines.length; at += 1) {
    const { back } = lines[at]!;
    const other = openingAt(reading, back);
    const isOther = other !== undefined && startsOther(opening, other, back);
    if (!back.startsWith(opening.line) || isOther || isOwnQuote(lines[at - 1]!, lines[at]!)) {
      return closes ? 0 : at - 1;
    }
    if (closes && back.endsWith(opening.closing)) {
      return at;
    }
  }
  return closes ? 0 : lines.length - 1;
}

/** The style with no look that starts a line by its text, by the prefix rules or by the format. */
function startsRun(reading: ClassifyReading, line: string, back: string): Opening | undefined {
  const byRules = styleByRules(reading, line);
  const opening = openingAt(reading, back);
  const isRules =
    byRules === undefined ||
    ('style' in byRules.style &&
      byRules.style.style === opening?.style &&
      byRules.taken !== undefined);
  return isRules && opening?.marker === undefined ? opening : undefined;
}

/**
 * The runs of more than one paragraph in a style whose text stands around the whole run.
 *
 * @param read - The file, and what the classification reads.
 * @param nodes - The top-level blocks.
 * @param apart - The blocks that come in as raw markup, which no run holds.
 */
export function styleRuns(
  read: FileReading,
  nodes: readonly RootContent[],
  apart: ReadonlySet<RootContent>,
): StyleRuns {
  const runs = new Map<RootContent, RunPart>();
  const { reading } = read;
  if (!reading.openings.some(spansParagraphs)) {
    return runs;
  }
  const lineAt = (node: Words, block: RootContent): Line => {
    const own = lineOf(read, node);
    const line = block.type === 'blockquote' ? withQuoteSpace(own) : own;
    return {
      node,
      block,
      back: textStepsBack(line, reading.chain, reading.model),
      added: line.length - own.length,
      item: read.itemAt(node.position!.start.offset!),
    };
  };
  // Each stretch of paragraphs with nothing between them that ends a run.
  let stretch: Line[] = [];
  const readStretch = () => {
    for (let at = 0; at < stretch.length; at += 1) {
      const { node, back, added, item } = stretch[at]!;
      const first = startsRun(reading, lineOf(read, node), back);
      if (first === undefined) {
        continue;
      }
      const { start, end } = placeOf(node, read.from);
      // The text of the first paragraph starts after the text that its style writes.
      const taken = lineStart(read, node) + first.text.length - added;
      const lines = linesOfRun(read, node, first, { start: Math.max(start, taken), end });
      const opening = lines.last;
      if (opening === undefined || !spansParagraphs(opening)) {
        continue;
      }
      const inItem = stretch.slice(at).filter((line) => line.item === item);
      const more = restOfRun(reading, opening, inItem);
      if (more === 0) {
        continue;
      }
      // Where another style starts inside the first paragraph, only the ones after it are in the run.
      const isWhole = opening === first && lines.more.every(({ style }) => style === first.style);
      for (let part = isWhole ? 0 : 1; part <= more; part += 1) {
        const text = part === 0 ? opening.text : opening.line;
        const closing = part === more ? opening.closing : opening.lineEnd;
        runs.set(inItem[part]!.node, {
          opening: { ...opening, text, closing },
          continues: part > 0,
        });
      }
      at += more;
    }
    stretch = [];
  };
  for (const node of nodes) {
    const words = apart.has(node) ? undefined : wordsOf(node);
    if (words === undefined) {
      readStretch();
    } else {
      stretch.push(...words.map((each) => lineAt(each, node)));
    }
  }
  readStretch();
  return runs;
}

/** The own text of a paragraph, and the style that it is in, if any. */
export interface RunLine extends BlockPlace {
  /** The name of the paragraph style. None for a paragraph in no style. */
  style?: string;
  /**
   * Where its line starts, where it starts the style of the paragraph before it again. The compile
   * writes the text of the style once for the two.
   */
  again?: number;
}

/** The paragraphs of one paragraph of Markdown, after its first. */
interface RunLines {
  /** Where the own text of the first ends in the file. */
  end: number;
  more: RunLine[];
  /** The style of the last one, if any, with the text that it writes. */
  last: Opening | undefined;
}

/** The first lines of a text. */
function linesFrom(text: string, count: number): string {
  let end = -1;
  for (let line = 0; line < count; line += 1) {
    end = text.indexOf('\n', end + 1);
    if (end === -1) {
      return text;
    }
  }
  return text.slice(0, end);
}

/** What starts on a line after a paragraph: the text that a style writes there, and the style. */
interface LineStart {
  text: string;
  opening?: Opening;
  /** Whether it is the style before it, from its start. */
  again?: true;
}

/**
 * What starts on a line after a paragraph in a style, or after one in none: another style by its
 * text, the next paragraph of the run, or plain text where the run has its end before the line.
 */
function startOfLine(
  reading: ClassifyReading,
  current: Opening | undefined,
  before: string,
  back: string,
): LineStart | undefined {
  const other = openingAt(reading, back);
  if (current === undefined) {
    return other?.marker === undefined && other ? { text: other.text, opening: other } : undefined;
  }
  if (other !== undefined && startsOther(current, other, back)) {
    const again = other.style === current.style ? { again: true as const } : {};
    return before.endsWith(current.closing)
      ? { text: other.text, opening: other, ...again }
      : undefined;
  }
  if (closesRun(current) && before.endsWith(current.closing)) {
    return { text: '' };
  }
  const goesOn =
    current.line !== '' &&
    back.startsWith(current.line) &&
    before.endsWith(current.lineEnd) &&
    !spacesStyle(reading.model.format, current.style);
  return goesOn ? { text: current.line, opening: current } : undefined;
}

/**
 * The paragraphs that follow the first one in a single paragraph of Markdown, where no empty line
 * parts them: each starts on a line with the text that the style writes before it, with the text of
 * another style, or right after the text that ends a run. A line inside bold, italics, code or a
 * link starts none, and neither does one after a style that the compile writes with an empty line
 * around each paragraph.
 *
 * @param read - The file.
 * @param node - The paragraph of Markdown.
 * @param opening - The style of its first paragraph.
 * @param own - Where the own text of all of it stands in the file, with the text after the last
 *   paragraph that a style writes.
 */
export function linesOfRun(
  read: FileReading,
  node: Words,
  opening: Opening,
  own: BlockPlace,
): RunLines {
  const { reading, from, body } = read;
  const rows = rowsBack(reading.chain, reading.model);
  const inside = node.children
    .filter(({ type }) => type !== 'text')
    .map((child) => placeOf(child, from));
  const longest = Math.max(...reading.openings.map(({ text }) => text.split('\n').length));
  const lines: (BlockPlace & { opening: Opening | undefined; again?: number })[] = [
    { ...own, opening },
  ];
  let next = body.indexOf('\n', own.start - from);
  for (; next !== -1 && from + next < own.end; next = body.indexOf('\n', next + 1)) {
    const at = from + next;
    const line = linesFrom(body.slice(next + 1, own.end - from), longest);
    const { back, backOf } = placesBack(line, rows);
    const last = lines.at(-1)!;
    const starts = startOfLine(reading, last.opening, body.slice(0, next), back);
    const taken = starts && placeAtBack(backOf, line.length, starts.text.length, 'first');
    if (taken === undefined || inside.some(({ start, end }) => start < at && at < end)) {
      continue;
    }
    const { opening: now, again } = starts!;
    const goesOn = now === last.opening && !again;
    last.end = at - ((goesOn ? last.opening?.lineEnd : last.opening?.closing)?.length ?? 0);
    lines.push({
      start: at + 1 + taken,
      end: own.end,
      opening: now,
      ...(again ? { again: at + 1 } : {}),
    });
    next += taken;
  }
  const last = lines.at(-1)!;
  const closing = last.opening?.closing ?? '';
  if (body.slice(0, last.end - from).endsWith(closing)) {
    last.end -= closing.length;
  }
  const [first, ...others] = lines;
  const more = others.map(({ start, end, opening: each, again }): RunLine => ({
    start,
    end,
    ...(each === undefined ? {} : { style: each.style }),
    ...(again === undefined ? {} : { again }),
  }));
  return { end: first!.end, more, last: last.opening };
}
