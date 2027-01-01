/**
 * The lines of a Markdown paragraph as paragraphs, for a format that writes each paragraph on a line
 * of its own. Markdown reads such lines as one paragraph, so the changes of a file compare and come
 * back line by line only by the places here.
 */
import type { Blockquote, Delete, Emphasis, Nodes, Paragraph, RootContent, Strong } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { markdownTree } from './markdown-tree.ts';
import { spanOf } from './typed-places.ts';
import { lineEndsIn } from './soft-wraps.ts';

/** What a line of a paragraph can be where it stands alone: text, or raw markup of its own. */
const ALONE: ReadonlySet<string> = new Set(['paragraph', 'definition', 'html']);

/** Whether a line reads as text or as raw markup where it stands alone, and not as a list. */
function standsAlone(line: string): boolean {
  const { children } = markdownTree(line);
  const [first] = children;
  return children.length === 1 && ALONE.has(first!.type);
}

/** Lines with each one that does not stand alone as a part of the line before it. */
function aloneIn(text: string, lines: readonly BlockPlace[]): BlockPlace[] {
  const places: BlockPlace[] = [];
  for (const line of lines) {
    const last = places.at(-1);
    if (last !== undefined && !standsAlone(text.slice(line.start, line.end))) {
      last.end = line.end;
    } else {
      places.push({ ...line });
    }
  }
  return places;
}

/**
 * The lines of a paragraph, each by its place in the text. A line end in bold text, a link, code or
 * another form parts no lines, since each half would read otherwise. A line that would not be a
 * paragraph alone, such as one that starts like a list, stays with the line before it.
 *
 * @param text - The text that the paragraph was read from.
 * @param node - The paragraph.
 */
export function linePlaces(text: string, node: Paragraph): BlockPlace[] {
  const { start, end } = spanOf(node);
  const ends = node.children
    .filter(({ type }) => type === 'text')
    .flatMap((child) => lineEndsIn(text, spanOf(child)));
  const lines = [start, ...ends.map((each) => each.end)].map((from, at) => ({
    start: from,
    end: ends[at]?.start ?? end,
  }));
  return aloneIn(text, lines);
}

/** Each paragraph in a node, which can be the node. */
function paragraphsIn(node: Nodes): Paragraph[] {
  if (node.type === 'paragraph') {
    return [node];
  }
  return 'children' in node ? node.children.flatMap(paragraphsIn) : [];
}

/** The mark of a quote at the start of a line. */
const QUOTE_MARK = /^ {0,3}>/;

/** A part of a quote as a compile wrote it: lines with the quote's mark, or one line with none. */
interface QuotePart extends BlockPlace {
  isQuoted: boolean;
}

/**
 * The parts of a quote that a compile wrote. The compile marks each line of a quote, and it writes the
 * next paragraph on the next line, which Markdown reads as a part of the quote. A line with no mark
 * goes on over a line break or a link, as a line of a paragraph does.
 *
 * @param text - The text that the quote was read from.
 * @param node - The quote.
 */
export function quoteParts(text: string, node: Blockquote): QuotePart[] {
  const { start, end } = spanOf(node);
  const parts: QuotePart[] = [];
  const ends = paragraphsIn(node)
    .flatMap(({ children }) => children.filter(({ type }) => type === 'text'))
    .flatMap((child) => lineEndsIn(text, spanOf(child)));
  let from = start;
  for (const line of text.slice(start, end).split('\n')) {
    const isQuoted = QUOTE_MARK.test(line);
    const last = parts.at(-1);
    const to = from + line.length;
    const goesOn = isQuoted
      ? last?.isQuoted === true
      : (last?.isQuoted === false && !ends.some((each) => each.start < from && from <= each.end)) ||
        !standsAlone(line);
    if (last !== undefined && goesOn) {
      last.end = to;
    } else {
      parts.push({ start: from, end: to, isQuoted });
    }
    from = to + 1;
  }
  return parts;
}

/** The line ends in the text of a node that part its lines as they come in. A link and code stay whole. */
function textEnds(text: string, node: Nodes): BlockPlace[] {
  if (node.type === 'text') {
    return lineEndsIn(text, spanOf(node));
  }
  return node.type !== 'link' && 'children' in node
    ? node.children.flatMap((child) => textEnds(text, child))
    : [];
}

/**
 * The lines of a paragraph with the blocks that each comes in as. None where the blocks are not those
 * of its lines.
 *
 * @param text - The text that the paragraph was read from.
 * @param node - The paragraph.
 * @param blocks - The blocks of the whole paragraph, in order.
 * @param isRaw - Whether it comes in as raw markup, whose every line is a block.
 */
export function linesWithBlocks<T>(
  text: string,
  node: Paragraph,
  blocks: readonly T[],
  isRaw: boolean,
): (BlockPlace & { blocks: T[] })[] | undefined {
  const ends = textEnds(text, node);
  let from = 0;
  const lines = linePlaces(text, node).map((place) => {
    const count = isRaw
      ? text.slice(place.start, place.end).split('\n').length
      : 1 + ends.filter(({ start, end }) => place.start <= start && end <= place.end).length;
    from += count;
    return { ...place, blocks: blocks.slice(from - count, from) };
  });
  return from === blocks.length ? lines : undefined;
}

/** The marks that a look writes before its text and after it. */
interface LookMarks {
  open: string;
  close: string;
}

const isLook = (node: Nodes): node is Delete | Emphasis | Strong =>
  node.type === 'emphasis' || node.type === 'strong' || node.type === 'delete';

/** What stands in the place of each line end in bold, italic or struck text: the marks end, and start again. */
function lookEnds(
  text: string,
  node: Nodes,
  around: LookMarks,
): (BlockPlace & { between: string })[] {
  if (node.type === 'text' && around.open !== '') {
    return lineEndsIn(text, spanOf(node)).map((place) => ({
      ...place,
      between: `${around.close}\n${around.open}`,
    }));
  }
  if (isLook(node)) {
    const { start, end } = spanOf(node);
    const first = spanOf(node.children[0]!).start;
    const last = spanOf(node.children.at(-1)!).end;
    const marks = {
      open: around.open + text.slice(start, first),
      close: text.slice(last, end) + around.close,
    };
    return node.children.flatMap((child) => lookEnds(text, child, marks));
  }
  return [];
}

/**
 * A text with the marks of bold, italic and struck text on each line, where such text goes over a line end.
 * So each line reads alone as it does in its paragraph.
 *
 * @param text - The text that the nodes were read from.
 * @param nodes - Its paragraphs whose lines are paragraphs.
 */
export function looksByLine(text: string, nodes: readonly RootContent[]): string {
  const ends = nodes.flatMap((node) =>
    'children' in node
      ? node.children.flatMap((child) => lookEnds(text, child, { open: '', close: '' }))
      : [],
  );
  return ends.reduceRight(
    (changed, { start, end, between }) => changed.slice(0, start) + between + changed.slice(end),
    text,
  );
}
