/** Typed edits on a document's paragraphs: to add them, remove them, and restyle them. */
import type { DocumentText } from '../document/document.ts';
import { joinsList, listShape, makeListItem, renumberLists, startsAlike } from './edit-lists.ts';
import type { ListShape } from './edit-lists.ts';
import {
  endAtParagraphEnd,
  join,
  openAfter,
  openAtText,
  openBeforeText,
  openNear,
  openWhere,
  transition,
} from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import {
  EditError,
  firstText,
  inlineNodes,
  namedStyle,
  paragraphAt,
  sampleOf,
  styledLook,
  styleAt,
  styleIndex,
} from './edit-pieces.ts';
import type { NewParagraph, Styles } from './edit-pieces.ts';
import { cutsNote, cutsTable, NOTE_ACROSS } from './edit-places.ts';
import { inOneStep } from './in-one-step.ts';
import { plainNeighbour, unstyledNeighbour } from './plain-neighbour.ts';
import { lookOf } from './edit-styles.ts';
import { paragraphOff } from './stated-off.ts';
import { isEmptyParagraph, setTextApart, withoutSpace } from './own-space.ts';
import { setSpace } from './paragraph-spacing.ts';
import { blockEdge, setBlockEdge } from './style-blocks.ts';
import type { BlockEdge } from './style-blocks.ts';
import { headingTagOf } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { isSameLook, withoutLooks } from '../rtf/font-faces.ts';
import { paragraphLines } from './line-feeds.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import { headingLevel } from '../markdown/style-mapping.ts';
import { same } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/** Paragraphs that go into a document one after another, and go in together at the end. */
interface Adding {
  project: Styles;
  document: DocumentText;
  at: number;
  /** What is open after the last paragraph made, or before the first. */
  open: Open;
  /** What is open after the paragraphs that the edit adds, which the text there goes on with. */
  after: Open;
  /** The paragraphs on either side of the place. */
  before: Paragraph | undefined;
  next: Paragraph | undefined;
  /** The paragraphs made so far. */
  added: Paragraph[];
  /** The look of plain text when the document has none to copy. */
  plain: PlainLook | undefined;
  /** What is open where each paragraph starts, from a caller that knows it. */
  opens: OpenAt | undefined;
  /** What is open where each paragraph from the one before the place on starts. */
  near: OpenAt;
  /** How the paragraphs on either side of the place stand to each other, in one style. */
  edge: BlockEdge | undefined;
}

/** What makes the next paragraph, besides its text. */
type Shape = Pick<NewParagraph, 'style' | 'level' | 'list'>;

/** The last item of the list at the end of some paragraphs that sits no deeper than a level. */
function itemAbove(paragraphs: readonly Paragraph[], level: number): Paragraph | undefined {
  const last = paragraphs.findLast(
    ({ marker, format }) => !marker || (format.list?.level ?? 0) <= level,
  );
  return last?.marker ? last : undefined;
}

/** How the next paragraph looks, from its style and from the text around it. */
function nextLook(
  { project, document, at, open, after, before, next, added, plain, opens }: Adding,
  { style, list, level: given }: Shape,
) {
  const previous = added.at(-1) ?? before;
  const named = style === undefined ? undefined : namedStyle(project, style);
  const sample = named && sampleOf(named);
  const index = named && styleIndex(document, named);
  const marker = named?.lists?.[0] ?? (list && (list.ordered ? '{decimal}.' : '{disc}'));
  const fits = (item: Paragraph | undefined): item is Paragraph =>
    !!item?.marker && (!list || joinsList(document, item, list));
  const above = list && itemAbove([...document.paragraphs.slice(0, at), ...added], list.level);
  const continues =
    open.paragraph === index ? [previous, above].find((item) => fits(item)) : undefined;
  const goesOn =
    fits(next) &&
    (!list || startsAlike(document, next, list)) &&
    openBeforeText(next, after).paragraph === index;
  const beside = marker === undefined ? undefined : (continues ?? (goesOn ? next : undefined));
  // A list item takes the look of the list it joins. Other text takes that of plain text before
  // it. Bold, italic, underline and strike are the words' own, so new text takes none of them.
  const neighbour = plainNeighbour(document, at, true, opens);
  const near = beside?.end.format ?? firstText(neighbour?.content ?? [])?.format;
  const copied = near ? withoutLooks(near, document.fonts) : (plain?.character ?? {});
  const character = named ? styledLook(named, copied) : copied;
  const level = given ?? (named && headingLevel(named));
  // An item in no style takes no space of the text around its list, which would part its items.
  const around = sample?.format ?? unstyledNeighbour(document, at, opens)?.format ?? plain?.format;
  const format = sample || marker === undefined ? around : withoutSpace(around ?? {});
  return { previous, sample, index, marker, beside, format, character, level };
}

/** Makes the next paragraph, in its look, of nodes that are in that look already. */
function addNext(
  adding: Adding,
  { list }: Shape,
  look: ReturnType<typeof nextLook>,
  nodes: readonly MarkupNode[],
): void {
  const { document, open } = adding;
  const { previous, sample, index, marker, beside, format, character, level } = look;
  const heading = level !== undefined;
  const wanted: Open = index === undefined ? {} : { paragraph: index };
  if (heading) {
    wanted.heading = level;
  }
  // A style's prefix goes around the whole of a run of it, so a heading is always a run of its
  // own. As Scrivener writes it: keep-with-next, then what ends and starts, and it runs through
  // its paragraph mark, to end in the next paragraph.
  const from =
    marker !== undefined && previous ? endAtParagraphEnd(previous, open, wanted, character) : open;
  const content = [
    ...(sample?.before.filter((node) => !headingTagOf(node)) ?? []),
    ...(heading ? transition(open, {}, character) : []),
    ...transition(heading ? {} : from, wanted, character),
    ...nodes,
    ...(heading ? [] : (sample?.after ?? [])),
  ];
  const paragraph: Paragraph = {
    format: format ?? {},
    content: structuredClone(content),
    end: { kind: 'paragraph', format: character },
  };
  if (marker !== undefined) {
    makeListItem(document, paragraph, marker, beside, character, list ?? { level: 0 });
  }
  // A style's look leaves bold and italic unset: they are off as the text before them has them.
  paragraphOff(paragraph, previous?.end.format ?? {});
  adding.open = wanted;
  adding.added.push(paragraph);
}

/** A paragraph's last node, when it ends the paragraph style `index`. */
function endsStyle({ content }: Paragraph, index: number): boolean {
  const last = content.at(-1);
  return (
    last?.kind === 'style' && last.scope === 'paragraph' && last.closing && last.index === index
  );
}

/** A new document opens as the project's own do: the styles' samples are Scrivener's writing. */
export function startDocument(project: Styles, document: DocumentText): void {
  const written = project.styles.find(({ format }) => Object.keys(format.settings).length > 0);
  if (written && document.source === '') {
    document.settings = written.format.settings;
  }
}

/**
 * Adds paragraphs before the paragraph at `at`, or after the last when `at` is the length. An edit
 * that stops leaves the document as it was.
 */
export const insertParagraphs = (
  project: Styles,
  document: DocumentText,
  at: number,
  paragraphs: NewParagraph[],
  plain?: PlainLook,
): Promise<void> =>
  inOneStep(document, (copy) =>
    insertParagraphsIn(project, copy, at, paragraphs.flatMap(paragraphLines), plain),
  );

/**
 * Adds paragraphs as `insertParagraphs` does, as it goes, in a document that its caller drops if it
 * stops. It makes one after another, as each goes on from the one before it. Given `opens`, it takes
 * what is open where a paragraph starts from that, and reads none of the paragraphs before `at`.
 */
export async function insertParagraphsIn(
  project: Styles,
  document: DocumentText,
  at: number,
  paragraphs: NewParagraph[],
  plain?: PlainLook,
  opens?: OpenAt,
): Promise<void> {
  const [first] = paragraphs;
  if (!first) {
    return;
  }
  const adding = startAdding(project, document, at, first, plain, opens);
  for (const paragraph of paragraphs) {
    const look = nextLook(adding, paragraph);
    const nodes = await inlineNodes(project, document, paragraph.text, look.character);
    addNext(adding, paragraph, look, nodes);
  }
  endAdding(adding);
  const inGap = adding.next !== undefined && isEmptyParagraph(adding.next);
  setTextApart(project, document, { first: at, count: paragraphs.length }, inGap, opens);
  paragraphs.forEach(({ space }, offset) => {
    if (space) {
      setSpace(project, document, at + offset, space, opens);
    }
  });
}

/**
 * Starts to add paragraphs at a place, the first in the shape given. It refuses a place that takes
 * none.
 */
function startAdding(
  project: Styles,
  document: DocumentText,
  at: number,
  first: Shape,
  plain: PlainLook | undefined,
  opens: OpenAt | undefined,
): Adding {
  if (cutsTable(document, at)) {
    throw new EditError('A paragraph cannot go inside a table.');
  }
  if (cutsNote(document, at)) {
    throw new EditError(NOTE_ACROSS);
  }
  startDocument(project, document);
  const near = openNear(document, at, opens);
  const after = near(at);
  const edge = blockEdge(document, at, near);
  const before = document.paragraphs[at - 1];
  const next = document.paragraphs[at];
  const style = first.style === undefined ? undefined : namedStyle(project, first.style);
  const index = style ? document.styleIds.indexOf(style.id) : -1;
  const continues =
    style &&
    first.level === undefined &&
    !sampleOf(style).before.some((node) => headingTagOf(node));
  let open = after;
  // Text that goes on from a style that ends just before it joins that style, and does not start
  // it anew: a style's prefix and suffix go around the whole of it.
  if (before && continues && index >= 0 && endsStyle(before, index)) {
    before.content.pop();
    open = { ...after, paragraph: index };
  }
  return { project, document, at, open, after, before, next, added: [], plain, opens, near, edge };
}

/** Puts the paragraphs made in the document, with what is open after them as it was. */
function endAdding({ document, at, open, after, before, added, near, edge }: Adding): void {
  const last = added.at(-1)!;
  // The text after an item in no style can be a paragraph mark alone, which the compile writes as the
  // line break that the item has none of. It stays after such an item.
  const isBare = last.marker !== undefined && open.paragraph === undefined;
  const endsInMark = before?.end.kind === 'paragraph' && isBare && !last.format.spaceAfter;
  document.paragraphs.splice(at, 0, ...added);
  // The last paragraph of a document has no mark, so new text takes that from it.
  if (before?.end.kind === 'document') {
    before.end = { ...before.end, kind: 'paragraph' };
  }
  if (at + added.length === document.paragraphs.length && !endsInMark) {
    last.end = { ...last.end, kind: 'document' };
  }
  const heading = open.heading !== undefined;
  join(document, at + added.length, open, after, last.end.format, heading);
  // A heading is a block of its own. Any other text goes in the block that it is beside.
  if (!heading) {
    setBlockEdge(document, at + added.length, edge ?? 'joined', near);
  }
  renumberLists(document, added);
}

/**
 * Removes `count` paragraphs from `first`. What is open after them stays as it was. Given `opens`,
 * it takes what is open where `first` starts from that, and reads none of the paragraphs before it.
 */
export function removeParagraphs(
  document: DocumentText,
  first: number,
  count: number,
  opens?: OpenAt,
): void {
  if (cutsTable(document, first) || cutsTable(document, first + count)) {
    throw new EditError('An edit can remove a whole table, but not part of one.');
  }
  if (cutsNote(document, first) || cutsNote(document, first + count)) {
    throw new EditError(NOTE_ACROSS);
  }
  const near = openNear(document, first, opens);
  const before = near(first);
  const after = near(first + count);
  const isOne = Array.from({ length: count + 1 }, (_, at) => first + at).every(
    (at) => blockEdge(document, at, near) === 'joined',
  );
  const removed = document.paragraphs.splice(first, count);
  const last = removed.at(-1);
  if (!last) {
    return;
  }
  const previous = document.paragraphs[first - 1];
  // A table's last cell keeps its row's ending: a document can end with a table. The mark before such a
  // table stays once it goes, as it can be an empty line of the person's.
  if (previous?.end.kind === 'paragraph' && last.end.kind === 'document') {
    previous.end = { ...previous.end, kind: 'document' };
  }
  join(document, first, before, after, last.end.format);
  // Two items that come beside each other are in one run of their list's style, as in any list.
  const areItems = [previous, document.paragraphs[first]].every((beside) => beside?.marker);
  setBlockEdge(document, first, isOne || areItems ? 'joined' : 'apart', near);
  renumberLists(document, removed);
}

/** Whether a node belongs to a paragraph's style, not to what the paragraph holds. */
function ofParagraphStyle(node: MarkupNode): boolean {
  if (node.kind === 'style') {
    return node.scope === 'paragraph';
  }
  return node.kind === 'tag';
}

/**
 * Puts a paragraph in a paragraph style, or in none. All it holds stays, and its text takes the
 * new style's look as Scrivener applies one. A Paragraph style changes no character attribute. A
 * Paragraph+Character style makes all text alike but what is in a character style, each with the
 * font family and size only as `FontChange` says. With no style, text in the old style's look
 * takes plain text's, the nearest plain text's or else `plain`, as the other edits take it. A
 * link keeps its own look. Given a `level`, the paragraph has that HTML header level. Otherwise it
 * has its style's. Given `opens`, it takes what is open where a paragraph starts from that, and
 * reads none of the paragraphs before this one.
 */
export function setParagraphStyle(
  project: Styles,
  document: DocumentText,
  paragraph: number,
  style: string | undefined,
  list?: ListShape | null,
  level?: number,
  plain?: PlainLook,
  opens?: OpenAt,
): void {
  const target = paragraphAt(document, paragraph);
  const { content, end } = target;
  const at = openAtText(document, paragraph, openWhere(document, paragraph, opens));
  const now = styleAt(project, document, at.paragraph);
  const shape = list === undefined ? listShape(document, target) : (list ?? undefined);
  const named = style === undefined ? undefined : namedStyle(project, style);
  const heading = level ?? (named && headingLevel(named));
  const kept = now?.name === style && same(listShape(document, target), shape);
  if (kept && at.heading === heading) {
    return;
  }
  const look = lookOf(project, document, paragraph, plain?.character, opens);
  // The paragraph can be the only plain text there is, which the others take their look from.
  const body = plain ?? (now || !look ? undefined : { format: {}, character: look });
  const nodes = content.filter((node) => !ofParagraphStyle(node));
  let open = at;
  const restyled = (node: MarkupNode, character: CharacterFormat) => {
    const styled = open.character !== undefined;
    open = openAfter([node], open);
    if (node.kind !== 'text' || styled) {
      return node;
    }
    if (named) {
      return { ...node, format: styledLook(named, node.format) };
    }
    return look && isSameLook(node.format, look, document.fonts)
      ? { ...node, format: character }
      : node;
  };
  const near = openNear(document, paragraph, opens);
  const edges = [paragraph, paragraph + 1].map((place) => blockEdge(document, place, near));
  removeParagraphs(document, paragraph, 1, opens);
  const remade: Shape = {
    ...(style === undefined ? {} : { style }),
    ...(shape ? { list: shape } : {}),
    ...(level === undefined ? {} : { level }),
  };
  const adding = startAdding(project, document, paragraph, remade, body, opens);
  const next = nextLook(adding, remade);
  addNext(
    adding,
    remade,
    next,
    nodes.map((node) => restyled(node, next.character)),
  );
  endAdding(adding);
  document.paragraphs[paragraph]!.end = end;
  // In the style it had, it keeps its place in its block. In another, it goes in those beside it.
  const own = now?.name === style ? edges : [undefined, 'joined' as const];
  for (const [side, edge] of own.entries()) {
    if (edge && heading === undefined) {
      setBlockEdge(document, paragraph + side, edge, near);
    }
  }
}
