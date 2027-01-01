/**
 * The captions of images, as Scrivener writes them: between the first brackets of the image's
 * reference, `![Caption][name]`. A caption beside the image is in straight quotes or square
 * brackets. One on the line before or after it is in square brackets or the format's captions
 * style.
 */
import type { OutputNode } from '../compile/output.ts';
import type { Line, TextInput } from './document-text.ts';
import type { TableLine } from './markdown-table.ts';
import { captionEdges, startsHeading } from './unwritten-text.ts';

/** An image's caption: its text, and the document's paragraph that it is, when it has its own. */
interface Caption {
  nodes: OutputNode[];
  source?: number | undefined;
  /** The text of a style that starts at the caption and goes on after it. */
  before: OutputNode[];
  /** The text of a style that ends at the caption and starts before it. */
  after: OutputNode[];
}

/** The typed text that a node holds, with none of a footnote's. */
function typedIn(node: OutputNode): string {
  if (node.kind === 'run') {
    return typedOf(node.children);
  }
  return node.kind === 'text' && !node.written ? node.text : '';
}

/** The typed text that nodes hold, with none of a footnote's. */
const typedOf = (nodes: readonly OutputNode[]): string => nodes.map(typedIn).join('');

/** Nodes without `count` characters of their typed text, from the start or the end. */
function withoutTyped(
  nodes: readonly OutputNode[],
  count: number,
  from: 'start' | 'end',
): OutputNode[] {
  let left = count;
  const kept: OutputNode[] = [];
  for (const node of from === 'start' ? nodes : nodes.toReversed()) {
    const cut = Math.min(left, typedIn(node).length);
    left -= cut;
    if (cut > 0 && node.kind === 'run') {
      kept.push({ ...node, children: withoutTyped(node.children, cut, from) });
    } else if (cut > 0 && node.kind === 'text') {
      const text = from === 'start' ? node.text.slice(cut) : node.text.slice(0, -cut);
      kept.push({ ...node, text });
    } else {
      kept.push(node);
    }
  }
  return from === 'start' ? kept : kept.toReversed();
}

/** The nodes of a caption with no brackets or quotes around it. */
function captionNodes(nodes: readonly OutputNode[]): OutputNode[] {
  const { before, after } = captionEdges(typedOf(nodes));
  return withoutTyped(withoutTyped(nodes, before, 'start'), after, 'end');
}

/** How many images a node refers to, those of a footnote aside. */
function imagesIn(node: OutputNode): number {
  if (node.kind === 'run') {
    return imageCount(node.children);
  }
  return node.kind === 'text' && node.image !== undefined ? 1 : 0;
}

/** How many images nodes refer to, those of a footnote aside. */
const imageCount = (nodes: readonly OutputNode[]): number =>
  nodes.reduce((sum, node) => sum + imagesIn(node), 0);

/** Nodes with the caption in the reference to their one image. */
const captioned = (nodes: readonly OutputNode[], caption: Caption): OutputNode[] =>
  nodes.map((node) => {
    if (node.kind === 'text' && node.image !== undefined) {
      const { nodes: children, source } = caption;
      return { kind: 'caption', image: node.image, children, source };
    }
    return node.kind === 'run' ? { ...node, children: captioned(node.children, caption) } : node;
  });

/** Nodes in two: those up to their image, in the style that it is in, and those after it. */
function splitAfterImage(nodes: readonly OutputNode[]): {
  upTo: OutputNode[];
  after: OutputNode[];
} {
  const at = nodes.findIndex((node) => imagesIn(node) > 0);
  const node = nodes[at]!;
  const inner = node.kind === 'run' ? splitAfterImage(node.children) : undefined;
  return {
    upTo: [
      ...nodes.slice(0, at),
      node.kind === 'run' && inner ? { ...node, children: inner.upTo } : node,
    ],
    after: [...(inner?.after ?? []), ...nodes.slice(at + 1)],
  };
}

/** How many nodes at the end of these are the text of a style that ends there. */
const closingCount = (nodes: readonly OutputNode[]): number =>
  nodes.length - 1 - nodes.findLastIndex(({ kind }) => kind !== 'markup');

/** Nodes whose one image takes the caption beside it. None where there is none beside it. */
function captionedBeside(nodes: readonly OutputNode[]): OutputNode[] | undefined {
  if (imageCount(nodes) !== 1) {
    return undefined;
  }
  const { upTo, after } = splitAfterImage(nodes);
  const words = after.slice(0, after.length - closingCount(after));
  if (typedOf(upTo) !== '' || captionEdges(typedOf(words)).kind !== 'beside') {
    return undefined;
  }
  const caption = { nodes: captionNodes(words), before: [], after: [] };
  return [...captioned(upTo, caption), ...after.slice(words.length)];
}

/** A node with the caption of an image that is alone in a footnote. */
function withNoteCaption(node: OutputNode): OutputNode {
  if (node.kind === 'footnote') {
    return { ...node, children: captionedBeside(node.children) ?? node.children };
  }
  return node.kind === 'run' ? { ...node, children: node.children.map(withNoteCaption) } : node;
}

/** Whether a line is code, or other markup that stays as typed. */
const isAsTyped = ({ raw, style }: Line, { format }: Pick<TextInput, 'format'>): boolean =>
  raw === true ||
  (style !== undefined &&
    (style === format.codeBlockStyle || format.styles.get(style)?.rawMarkup === true));

/** Whether a line is a heading, by its header level or the text of its style. */
function isHeading({ heading, style }: Line, { format }: Pick<TextInput, 'format'>): boolean {
  const { prefix = '', paraPrefix = '' } = format.styles.get(style ?? '') ?? {};
  return heading !== undefined || startsHeading(prefix) || startsHeading(paraPrefix);
}

/** Whether a line can be a caption: it holds text, and no list item, table or image. */
const holdsWords = (line: Line | undefined): line is Line =>
  line !== undefined && !line.list && !line.table && !line.image && line.typed !== '';

/** Whether a line is in square brackets, and is no code and no heading. */
const isBracketed = (line: Line | undefined, input: Pick<TextInput, 'format'>): line is Line =>
  holdsWords(line) &&
  captionEdges(typedOf(line.nodes)).kind === 'line' &&
  !isAsTyped(line, input) &&
  !isHeading(line, input);

/** The caption that a line is, by its square brackets or by the format's captions style. */
function captionOf(line: Line | undefined, input: Pick<TextInput, 'format'>): Caption | undefined {
  if (!holdsWords(line)) {
    return undefined;
  }
  const { nodes, style, source, opens, goesOn } = line;
  const isStyled = style !== undefined && style === input.format.captionStyle;
  const isBracket = isBracketed(line, input) && (style === undefined || isStyled);
  if (!isStyled && !isBracket) {
    return undefined;
  }
  const first = nodes.findIndex(({ kind }) => kind !== 'markup');
  // A style that starts and ends on the line has all of its text in the caption.
  const from = opens && goesOn ? first : 0;
  const to = opens || goesOn ? nodes.length : nodes.length - closingCount(nodes);
  const words = nodes.slice(from, to);
  return {
    nodes: isBracket ? captionNodes(words) : words,
    source,
    before: nodes.slice(0, from),
    after: nodes.slice(to),
  };
}

/** A table's line with the captions of the images that are alone in a paragraph of a cell. */
function withCellCaptions(line: Line & { table: TableLine }): Line {
  const rows = line.table.rows.map((row) =>
    row.map((held) => ({
      ...held,
      paragraphs: held.paragraphs.map(
        (nodes) => captionedBeside(nodes) ?? nodes.map(withNoteCaption),
      ),
    })),
  );
  return { ...line, table: { ...line.table, rows } };
}

/** Whether a line holds one image, and no words. */
const isImageAlone = ({ nodes }: { nodes: readonly OutputNode[] }): boolean =>
  imageCount(nodes) === 1 && typedOf(nodes).trim() === '';

/** Whether a cell has a paragraph in square brackets next to an image. */
const hasCellCaption = (paragraphs: readonly OutputNode[][]): boolean =>
  paragraphs.some(
    (nodes, at) =>
      isImageAlone({ nodes }) &&
      [paragraphs[at - 1], paragraphs[at + 1]].some(
        (beside) => beside && captionEdges(typedOf(beside)).kind === 'line',
      ),
  );

/** Whether a line is a table, with its rows. */
const isTable = (line: Line): line is Line & { table: TableLine } => line.table !== undefined;

/**
 * Lines with each image's caption in the image's reference. An image takes the caption of its own
 * line first, then the one above it, then the one under it. A line in square brackets that the
 * compile keeps as text next to an image goes into what the compile leaves out.
 *
 * @param lines - The document's lines, in order.
 * @param input - What the compile reads, with its format.
 * @returns The lines, without those that were captions.
 */
export function withCaptions(
  lines: readonly Line[],
  input: Pick<TextInput, 'format' | 'leftOut'>,
): Line[] {
  const written: Line[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at]!;
    if (isTable(line)) {
      if (line.table.rows.flat().some(({ paragraphs }) => hasCellCaption(paragraphs))) {
        input.leftOut?.add('text-to-markdown/image-caption-as-text');
      }
      written.push(withCellCaptions(line));
      continue;
    }
    const beside = isAsTyped(line, input) ? undefined : captionedBeside(line.nodes);
    const isAlone = isImageAlone(line);
    const before = written.at(-1);
    const above = isAlone ? captionOf(before, input) : undefined;
    const under = isAlone && !above ? captionOf(lines[at + 1], input) : undefined;
    const caption = above ?? under;
    if (above) {
      written.pop();
    } else if (under) {
      at += 1;
    } else if (isAlone && [before, lines[at + 1]].some((each) => isBracketed(each, input))) {
      input.leftOut?.add('text-to-markdown/image-caption-as-text');
    }
    const nodes = caption
      ? [...caption.before, ...captioned(line.nodes, caption), ...caption.after]
      : (beside ?? line.nodes);
    written.push({ ...line, nodes: nodes.map(withNoteCaption) });
  }
  return written;
}
