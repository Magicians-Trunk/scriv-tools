/** The split of a paragraph in two, and the join of some into one, each with all that it holds. */
import type { DocumentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { renumberLists } from './edit-lists.ts';
import { isPiece } from './edit-pieces.ts';
import { setBlockEdge } from './style-blocks.ts';
import type { BlockEdge } from './style-blocks.ts';
import { kept } from './text-cuts.ts';

/** Where to cut the text of a paragraph. */
interface Cut {
  /** Where the first part ends. The text from here to `end` goes: the space there, or nothing. */
  start: number;
  /** Where the second part starts. */
  end: number;
  /** How many of the paragraph's notes and pictures are in the first part. */
  notes: number;
}

/** How far a walk through the nodes of a paragraph has come: in its text, and in its notes. */
interface Walk {
  at: number;
  notes: number;
}

/** Whether a node ends a style or a heading. */
const isEnd = (node: MarkupNode) => node.kind === 'style' && node.closing;

/** The parts of a node on both sides of a cut. */
function nodeParts(node: MarkupNode, cut: Cut, walk: Walk): [MarkupNode[], MarkupNode[]] {
  const from = walk.at;
  if (node.kind === 'link') {
    const [head, tail] = cutNodes(node.content, cut, walk);
    const linked = (content: MarkupNode[]) => (content.some(isPiece) ? [{ ...node, content }] : []);
    return [linked(head), linked(tail)];
  }
  const text = markupText([node]);
  walk.at += text.length;
  if (text === '') {
    walk.notes += 1;
    return walk.notes <= cut.notes ? [[node], []] : [[], [node]];
  }
  if (walk.at <= cut.start) {
    return [[node], []];
  }
  if (from >= cut.end) {
    return [[], [node]];
  }
  const [head, tail] = [Math.max(cut.start - from, 0), cut.end - from];
  return [kept(node, text.slice(0, head)), kept(node, text.slice(tail))];
}

/**
 * The nodes on both sides of a cut. A style that is open there goes on in the second part. A marker
 * right at the cut is in the first part where it ends a style, and else in the second.
 */
function cutNodes(
  nodes: readonly MarkupNode[],
  cut: Cut,
  walk: Walk,
): [MarkupNode[], MarkupNode[]] {
  const head: MarkupNode[] = [];
  const tail: MarkupNode[] = [];
  let markers: MarkupNode[] = [];
  for (const node of nodes) {
    if (!isPiece(node)) {
      markers.push(node);
      continue;
    }
    const [before, after] = nodeParts(node, cut, walk);
    if (tail.length === 0) {
      const ended = markers.findIndex((marker) => !isEnd(marker));
      const count = before.length > 0 || ended < 0 ? markers.length : ended;
      head.push(...markers.splice(0, count));
    }
    head.push(...before);
    tail.push(...markers, ...after);
    markers = [];
  }
  return [head, [...tail, ...markers]];
}

/** A part of a paragraph, by where it starts there, and its place before the splits and the joins. */
export interface BaseSpan {
  /** Where the part starts in the paragraph's text. */
  at: number;
  /** The paragraph that it was in. */
  paragraph: number;
  /** Where it started there. */
  start: number;
}

/**
 * Splits a paragraph in place. Both parts keep its style, its layout and its list.
 *
 * @param edge - How the second part stands to the first, where they are in one paragraph style.
 * @param spans - Where each part of each paragraph was, which changes with the document.
 */
export function cutParagraph(
  document: DocumentText,
  paragraph: number,
  cut: Cut,
  edge: BlockEdge | undefined,
  spans: BaseSpan[][],
): void {
  const whole = document.paragraphs[paragraph]!;
  const [head, tail] = cutNodes(whole.content, cut, { at: 0, notes: 0 });
  const { form: _, ...rest } = structuredClone(whole);
  const second = { ...rest, content: tail };
  const end = { kind: 'paragraph' as const, format: whole.end.format };
  document.paragraphs.splice(paragraph, 1, { ...whole, content: head, end }, second);
  if (edge) {
    setBlockEdge(document, paragraph + 1, edge);
  }
  renumberLists(document, [second], new Set([second]));
  const own = spans[paragraph]!;
  const last = own.findLast(({ at }) => at <= cut.end)!;
  spans.splice(
    paragraph,
    1,
    own.filter(({ at }) => at === 0 || at < cut.start),
    [
      { at: 0, paragraph: last.paragraph, start: last.start + cut.end - last.at },
      ...own.filter(({ at }) => at > cut.end).map((span) => ({ ...span, at: span.at - cut.end })),
    ],
  );
}

/**
 * Joins a paragraph in place with the `count` ones after it, all but the last of them blank. The
 * result keeps the layout of the first.
 */
export function joinParagraphs(
  document: DocumentText,
  { first, count, space }: { first: number; count: number; space: string },
  spans: BaseSpan[][],
): void {
  const one = document.paragraphs[first]!;
  const other = document.paragraphs[first + count]!;
  const at = markupText(one.content).length + space.length;
  const { format } = one.end;
  const between = space === '' ? [] : [{ kind: 'text' as const, text: space, format }];
  const content = [...one.content, ...between, ...other.content];
  document.paragraphs.splice(first, count + 1, { ...one, content, end: other.end });
  renumberLists(document, [one]);
  const moved = spans[first + count]!.map((span) => ({ ...span, at: span.at + at }));
  spans.splice(first, count + 1, [...spans[first]!, ...moved]);
}
