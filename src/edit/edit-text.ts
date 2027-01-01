/** Typed edits on the text of a paragraph. */
import type { DocumentText } from '../document/document.ts';
import { emptyStyleEnd, openAfter, openWhere, transition } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import {
  EditError,
  inlineNodes,
  isPiece,
  namedStyle,
  paragraphAt,
  pieceNodes,
  styledLook,
  styleAt,
  styleIndex,
} from './edit-pieces.ts';
import type { Inline, Styles } from './edit-pieces.ts';
import { NOTE_ACROSS } from './edit-places.ts';
import { inOneStep } from './in-one-step.ts';
import { brokenPieces, brokenText, noteLines } from './line-feeds.ts';
import { joinedLinks, linkAfter, linkBefore } from './link-pieces.ts';
import { linkLines, stated } from './piece-looks.ts';
import { markupText, runsIn, runsOn } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { holdsNothing, inLook, noteAt, plainTextLook } from './edit-styles.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { linkField } from '../rtf/link-target.ts';
import { commonEnd, commonStart } from '../compare/text-compare.ts';
import { formatAfter, nodesOff } from './stated-off.ts';
import { besideAt, besideOf, cutsCleanly, cutText, kept, nodesAround } from './text-cuts.ts';

/** Where the one match of a text starts in a paragraph's text. Anything else stops. */
function findOnce(paragraph: Paragraph, find: string): number {
  const whole = markupText(paragraph.content);
  const start = whole.indexOf(find);
  if (start < 0) {
    throw new EditError(`The paragraph does not hold "${find}".`);
  }
  if (whole.includes(find, start + 1)) {
    throw new EditError(`The paragraph holds "${find}" more than once.`);
  }
  return start;
}

/**
 * Where pieces go at a place with no length between nodes, and the formatting of the text beside
 * them there. Such a place is a choice of side: inside the style or link that ends or starts
 * there, or outside it. Pieces say for themselves what they are in. So they go on the side where
 * the first one's character style is open, or none is, if either side has that, never into a
 * link. None when the place is part of the way through a node's text, or there is no text.
 */
function placeFor({ project, document, nodes, open }: Replacing, at: number, pieces: Inline[]) {
  const [piece] = pieces;
  let total = 0;
  const places: number[] = [];
  for (const [index, node] of nodes.entries()) {
    if (total === at) {
      places.push(index);
    }
    total += markupText([node]).length;
  }
  if (total === at) {
    places.push(nodes.length);
  }
  const [left] = places;
  // With no text, the place is where the paragraph's opening markers end, as it is for a string.
  if (!piece || left === undefined || total === 0) {
    return undefined;
  }
  const opens = places.map((place) => openAfter(nodes.slice(0, place), open));
  // Paragraph and heading markers belong to the text, so only those around the text it is beside.
  const beside = left > 0 ? opens[0]! : opens.at(-1)!;
  const around = places.flatMap((_, index) =>
    opens[index]!.paragraph === beside.paragraph && opens[index]!.heading === beside.heading
      ? [index]
      : [],
  );
  const styled = (index: number) =>
    styleAt(project, document, opens[index]!.character)?.name === piece.style;
  const chosen = around.find(styled) ?? around[0]!;
  const place = places[chosen]!;
  const { character } = opens[chosen]!;
  const sides = [
    { node: nodes[left - 1], open: opens[0]! },
    { node: nodes[places.at(-1)!], open: opens.at(-1)! },
  ];
  const side = sides.find(({ node, open: there }) => node && there.character === character);
  const node = side?.node ?? nodes[place] ?? nodes[place - 1]!;
  return { place, format: besideAt(nodes, nodes.indexOf(node)) };
}

/** What stays of a node before a cut, where `open` is open before the node. */
const headOf = (node: MarkupNode, at: number, open: Open): MarkupNode[] =>
  node.kind === 'link'
    ? linkBefore(node, { open, at })
    : kept(node, cutText(node)?.slice(0, at) ?? '');

/** What stays of a node after a cut, where `open` is open before the node. */
const tailOf = (node: MarkupNode, at: number, open: Open): MarkupNode[] =>
  node.kind === 'link'
    ? linkAfter(node, { open: openAfter([node], open), at }, open)
    : kept(node, cutText(node)?.slice(at) ?? '');

/** Replaces a range of these nodes' text. */
async function replaceIn(
  replacing: Replacing,
  range: { start: number; end: number },
  text: string | Inline[],
  plain?: PlainLook,
): Promise<void> {
  const { project, document, nodes, marker, open } = replacing;
  if (typeof text !== 'string' && range.start === range.end) {
    const between = placeFor(replacing, range.start, text);
    if (between) {
      await spliceNodes(replacing, between.place, between.place, between.format, text);
      return;
    }
  }
  const { start, end } = nodesAround(nodes, range.start, range.end);
  const first = nodes[start.node];
  const last = nodes[end.node];
  if (!first || !last) {
    if (nodes.some(runsOn)) {
      throw new EditError(NOTE_ACROSS);
    }
    const at = emptyStyleEnd({ content: nodes, marker });
    const named = styleAt(project, document, openAfter(nodes.slice(0, at), open).paragraph);
    const body = plain?.character ?? {};
    const look = named ? styledLook(named, body) : body;
    nodes.splice(at, 0, ...(await inlineNodes(project, document, text, look)));
    return;
  }
  if (first === last && first.kind === 'link' && typeof text === 'string') {
    const inside = { ...replacing, nodes: first.content };
    const opened = openAfter(nodes.slice(0, start.node), open);
    await replaceIn({ ...inside, open: opened }, { start: start.offset, end: end.offset }, text);
    return;
  }
  // Pieces say for themselves whether they are in the link, so they can cut one.
  const cuts = (node: MarkupNode) => node.kind === 'link' && typeof text !== 'string';
  const isClean = (node: MarkupNode, offset: number) => cuts(node) || cutsCleanly(node, offset);
  if (!isClean(first, start.offset) || !isClean(last, end.offset)) {
    throw new EditError('The change ends partway through a link, footnote or annotation.');
  }
  await spliceNodes(replacing, start.node, end.node + 1, besideOf(first), text, {
    head: headOf(first, start.offset, openAfter(nodes.slice(0, start.node), open)),
    tail: tailOf(last, end.offset, openAfter(nodes.slice(0, end.node), open)),
  });
}

/** The place of a replace of nodes. */
interface Replacing {
  project: Styles;
  document: DocumentText;
  nodes: MarkupNode[];
  /** The marker of the paragraph, where it is a list item. */
  marker?: Paragraph['marker'];
  /** What is open before the nodes. */
  open: Open;
  /** The look of text there in no character style. */
  look: () => CharacterFormat;
}

/**
 * Pieces as nodes where `from` is open and the text there is in `format`. Each is in the
 * character style it names, or in none, whatever is open there. One in the style open there
 * takes the formatting of the text it goes in. One in another style takes that style's, and one
 * in no style takes the look of text in none. A linked piece's markers go inside its link, as
 * `inlineNodes` writes them. A linked piece in place of the same link keeps the lines that link
 * draws, as `linkLines` gives them. It gives what is open after them, and the formatting that the
 * markers there take.
 */
async function piecesAt(
  { project, document, look }: Replacing,
  pieces: Inline[],
  from: Open,
  format: CharacterFormat,
  replaced: readonly MarkupNode[],
) {
  const { character: _, ...outside } = from;
  const marker = from.character === undefined ? format : inLook(format, look());
  const baseOf = (named: ProjectStyle | undefined, character: number | undefined) => {
    if (character === from.character) {
      return stated(project, document, from, format);
    }
    if (named) {
      return styledLook(named, stated(project, document, from, marker));
    }
    return stated(project, document, from, marker);
  };
  let open: Open = from;
  const nodes: MarkupNode[] = [];
  for (const piece of pieces) {
    const named = piece.style === undefined ? undefined : namedStyle(project, piece.style);
    const wanted: Open = named ? { ...outside, character: styleIndex(document, named) } : outside;
    const base = { ...baseOf(named, wanted.character), ...linkLines(replaced, piece) };
    const made = await pieceNodes(piece, base, project.files);
    const [link] = made;
    if (piece.link && link?.kind === 'link') {
      const around = { ...marker, field: linkField(piece.link) };
      const inside = [
        ...transition(outside, wanted, around),
        ...link.content,
        ...transition(wanted, outside, around),
      ];
      nodes.push(...transition(open, outside, marker), { ...link, content: inside });
      open = outside;
      continue;
    }
    nodes.push(...transition(open, wanted, marker), ...made);
    open = wanted;
  }
  return { nodes, open, marker };
}

/** Takes out each character style opened and closed around nothing from `from` to `to`. */
export function dropEmptyStyles(nodes: MarkupNode[], from: number, to: number): void {
  for (let at = Math.min(to, nodes.length - 2); at >= Math.max(from, 0); at -= 1) {
    if (holdsNothing(nodes[at], nodes[at + 1])) {
      nodes.splice(at, 2);
    }
  }
}

/**
 * Puts new text in place of nodes from `start` to `end`, with what stays of them either side.
 * Text given as a string takes the formatting and style of what it replaces. Pieces say their own
 * style, so a style open where they go ends for one in another, and a style they leave with
 * nothing in it goes.
 */
async function spliceNodes(
  replacing: Replacing,
  start: number,
  end: number,
  format: CharacterFormat,
  text: string | Inline[],
  { head = [], tail = [] }: { head?: MarkupNode[]; tail?: MarkupNode[] } = {},
): Promise<void> {
  const { project, document, nodes, open } = replacing;
  const inNote = nodes.slice(0, start).some(runsOn) || nodes.slice(end).some(runsIn);
  if (inNote || nodes.slice(start, end).some((node) => runsOn(node) || runsIn(node))) {
    throw new EditError(NOTE_ACROSS);
  }
  const before = openAfter(nodes.slice(0, start), open);
  const after = openAfter(nodes.slice(0, end), open);
  // New text has bold and italic off as the text before it has them, or the text it replaces.
  const off = (added: MarkupNode[]) =>
    nodesOff(added, formatAfter([...nodes.slice(0, start), ...head], format)).nodes;
  if (typeof text === 'string') {
    const written = await inlineNodes(project, document, text, format);
    const ending = transition(before, after, format);
    nodes.splice(start, end - start, ...head, ...off([...written, ...ending]), ...tail);
    return;
  }
  const written = await piecesAt(replacing, text, before, format, nodes.slice(start, end));
  const ending = transition(written.open, after, written.marker);
  // New pieces beside a link, or in one, that go where it goes are a part of it.
  const from = nodes[start - 1]?.kind === 'link' ? start - 1 : start;
  const to = nodes[end]?.kind === 'link' ? end + 1 : end;
  const placed = joinedLinks([
    ...nodes.slice(from, start),
    ...head,
    ...off([...written.nodes, ...ending]),
    ...tail,
    ...nodes.slice(end, to),
  ]);
  nodes.splice(from, to - from, ...placed);
  dropEmptyStyles(nodes, from - 1, from + placed.length);
}

/** Nodes of a paragraph, or of a note in it, to replace text in. */
const replacingIn = (
  project: Styles,
  document: DocumentText,
  paragraph: number,
  nodes: MarkupNode[],
  plain: PlainLook | undefined,
  opens: OpenAt | undefined,
): Replacing => ({
  project,
  document,
  nodes,
  marker: paragraphAt(document, paragraph).marker,
  open: openWhere(document, paragraph, opens),
  look: () => plainTextLook(project, document, paragraph, plain, opens),
});

/**
 * Replaces a range of a paragraph's text as `replaceRange` does, as it goes, in a document that its
 * caller drops if it stops. Given `opens`, it takes what is open where a paragraph starts from that,
 * and reads none of the paragraphs before this one.
 */
export async function replaceRangeIn(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  range: { start: number; end: number },
  text: string | Inline[],
  plain?: PlainLook,
  opens?: OpenAt,
): Promise<void> {
  const { content } = paragraphAt(document, paragraph);
  const replacing = replacingIn(project, document, paragraph, content, plain, opens);
  await replaceIn(replacing, range, text, plain);
}

/**
 * Replaces a range of a paragraph's text, by offsets into the text `markupText` reads, across its
 * runs, styles and links. The text around it keeps its formatting. The new text takes the
 * formatting of the text it replaces, and each line feed in it is a line break. An edit that stops leaves the document as it was.
 */
export const replaceRange = (
  project: Styles,
  document: DocumentText,
  paragraph: number,
  range: { start: number; end: number },
  text: string | Inline[],
  plain?: PlainLook,
): Promise<void> =>
  inOneStep(document, (copy) =>
    replaceRangeIn(project, copy, paragraph, range, brokenText(text), plain),
  );

/**
 * Replaces the one place a paragraph holds `find`. An edit that stops leaves the document as it was.
 */
export async function replaceText(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  find: string,
  text: string | Inline[],
): Promise<void> {
  const start = findOnce(paragraphAt(document, paragraph), find);
  const range = { start, end: start + find.length };
  await replaceRange(project, document, paragraph, range, text);
}

/**
 * Changes the text inside a note as `replaceNoteText` does, as it goes, in a document that its
 * caller drops if it stops. Given `opens`, it takes what is open where a paragraph starts from that,
 * and reads none of the paragraphs before this one.
 */
export async function replaceNoteTextIn(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  piece: number,
  text: string,
  opens?: OpenAt,
): Promise<void> {
  const note = noteAt(paragraphAt(document, paragraph), paragraph, piece);
  const was = markupText(note.content);
  const start = commonStart(was, text);
  const end = commonEnd(was, text, start);
  const range = { start, end: was.length - end };
  const words = text.slice(start, text.length - end);
  await replaceIn(
    replacingIn(project, document, paragraph, note.content, undefined, opens),
    range,
    words,
  );
}

/**
 * Changes the text inside a footnote, annotation or Preserve Formatting, the piece `piece` as
 * `readParagraphs` lists it. Only the words that differ change, so what else the note holds, like
 * bold text, a link or an annotation's colour, stays. An edit that stops leaves the document as it
 * was.
 */
export const replaceNoteText = (
  project: Styles,
  document: DocumentText,
  paragraph: number,
  piece: number,
  text: string,
): Promise<void> =>
  inOneStep(document, (copy) => {
    const { content } = noteAt(paragraphAt(copy, paragraph), paragraph, piece);
    return replaceNoteTextIn(project, copy, paragraph, piece, noteLines(content, text));
  });

/**
 * Replaces a paragraph's pieces as `replaceInlines` does, as it goes, in a document that its caller
 * drops if it stops. Given `opens`, it takes what is open where a paragraph starts from that, and
 * reads none of the paragraphs before this one.
 */
export async function replaceInlinesIn(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  first: number,
  count: number,
  text: Inline[],
  plain?: PlainLook,
  opens?: OpenAt,
): Promise<void> {
  const { content } = paragraphAt(document, paragraph);
  const pieces = content.flatMap((node, index) => (isPiece(node) ? [index] : []));
  const start = pieces[first] ?? (pieces.at(-1) ?? -1) + 1;
  const end = count > 0 ? pieces[first + count - 1]! + 1 : start;
  const format = plainTextLook(project, document, paragraph, plain, opens);
  const open = openWhere(document, paragraph, opens);
  await spliceNodes(
    { project, document, nodes: content, open, look: () => format },
    start,
    end,
    format,
    text,
  );
}

/**
 * Replaces `count` of a paragraph's pieces, as `readParagraphs` lists them, from `first`. With
 * none to replace, the new ones go before that piece, or after the last. An edit that stops leaves
 * the document as it was.
 */
export const replaceInlines = (
  project: Styles,
  document: DocumentText,
  paragraph: number,
  first: number,
  count: number,
  text: Inline[],
  plain?: PlainLook,
): Promise<void> =>
  inOneStep(document, (copy) =>
    replaceInlinesIn(project, copy, paragraph, first, count, brokenPieces(text), plain),
  );
