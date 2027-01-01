/**
 * A stretch of a document's paragraphs, held exactly as they are, to put in another version of it.
 * What a typed edit cannot say goes this way: a table, a picture, a font. A stretch holds styles
 * by ID. It holds each list by its definition, and says which lists the version before the change
 * had, and which list each is in the document it goes in. Each other list goes in as a new list.
 */
import type { DocumentText } from '../document/document.ts';
import { renumberLists } from './edit-lists.ts';
import { join, openAt, openFrom, openNear, styleMarker } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import { EditError } from './edit-pieces.ts';
import { cutsNote, cutsTable, NOTE_ACROSS } from './edit-places.ts';
import { blockEdge, setBlockEdge } from './style-blocks.ts';
import type { BlockEdge } from './style-blocks.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { ListDefinition, ListOverride } from '../rtf/rich-text.ts';

/** What is open at a place, each style by its ID. */
export interface OpenIds {
  /** The paragraph style's ID. */
  paragraph?: string;
  /** The character style's ID. */
  character?: string;
  /** The heading's level. */
  heading?: number;
}

/** A list of a stretch that the document it goes in has too. */
export interface KeptList {
  /** The list's override in the stretch. */
  override: number;
  /** The same list's override in the document the stretch goes in. */
  as: number;
}

/** The edge of a block at one end of a stretch. */
export interface StretchEdge {
  /** Whether the two paragraphs there are in one block, or in two. */
  edge: BlockEdge;
  /** Set when the version before the change had it too, so the document's own edge goes before it. */
  isKept?: true;
}

/** The edges of blocks at the two ends of a stretch, each left out where the styles there differ. */
export interface StretchEdges {
  /** How the first paragraph stands to the one before it. */
  before?: StretchEdge;
  /** How the paragraph after the last one stands to it. */
  after?: StretchEdge;
}

/** A stretch of a document's paragraphs, with what they need of the document to go in another. */
export interface DocumentStretch {
  /** The paragraphs, copied exactly. */
  paragraphs: Paragraph[];
  /** The document's own style IDs and lists, which the paragraphs number. */
  styleIds: string[];
  /** The document's lists, which its list overrides name. */
  lists: ListDefinition[];
  /** The document's list overrides, which the paragraphs' list items name. */
  listOverrides: ListOverride[];
  /**
   * The lists the version before the change had too, each with its override there. Each other
   * list is one the change made, which goes in as a new list of its own.
   */
  kept: KeptList[];
  /** What is open before the paragraphs: styles by ID, and a heading by level. */
  open: OpenIds;
  /** What is open after the paragraphs. */
  after: OpenIds;
  /** How its ends stand to the paragraphs beside them in one style, where the change says so. */
  edges: StretchEdges;
  /** The document's settings, which a document with no text yet takes. */
  settings: DocumentText['settings'];
}

/** An edge of a stretch, or none. */
const edgeOf = (edge: BlockEdge | undefined, isKept = false): StretchEdge | undefined =>
  edge && { edge, ...(isKept && { isKept }) };

/** The edges at the two ends of a stretch, without those that there are none of. */
const edgesOf = (
  before: StretchEdge | undefined,
  after: StretchEdge | undefined,
): StretchEdges => ({ ...(before && { before }), ...(after && { after }) });

/**
 * The edges of a stretch, each with whether the old version had it too. A stretch that goes in
 * between two paragraphs, and goes on one of them, keeps the edge that the other one had.
 *
 * @param was - The old version's edges, before and after the paragraphs that the stretch goes in
 *   place of. With none of those, both are the edge at its place.
 * @param now - The stretch's edges in the new version.
 * @param count - How many paragraphs the stretch goes in place of.
 */
export function changedEdges(
  was: Record<'before' | 'after', BlockEdge | undefined>,
  now: StretchEdges,
  count: number,
): StretchEdges {
  const [before, after] = [now.before?.edge, now.after?.edge];
  const isBetween = count === 0;
  return edgesOf(
    edgeOf(
      before,
      before === was.before && (!isBetween || (before === 'apart' && after === 'joined')),
    ),
    edgeOf(after, after === was.after && (!isBetween || before === 'joined')),
  );
}

function openIds({ paragraph, character, heading }: Open, styleIds: string[]): OpenIds {
  return {
    ...(paragraph === undefined ? {} : { paragraph: styleIds[paragraph]! }),
    ...(character === undefined ? {} : { character: styleIds[character]! }),
    ...(heading === undefined ? {} : { heading }),
  };
}

/** The list an override names, when its lists define it. */
function listOf(document: Pick<DocumentText, 'lists' | 'listOverrides'>, override: number) {
  const entry = document.listOverrides.find((each) => each.override === override);
  return document.lists.find(({ id }) => id === entry?.listId);
}

/**
 * The lists two versions of a document share, by their paragraphs: for each list override of
 * `from`, the override that all of `to`'s copies of its items carry. A list is the same list by
 * its items, not by its number or its look: a save numbers a document's lists again in order, and
 * a list can change its look and stay one list.
 *
 * @param from - One version.
 * @param to - The other version.
 * @param copies - Each paragraph of `from` with its copy in `to`, by their indexes.
 * @returns The override in `to` of each list of `from` whose items `to` has, by its override.
 */
export function sharedLists(
  from: DocumentText,
  to: DocumentText,
  copies: Iterable<{ from: number; to: number }>,
): Map<number, number> {
  const found = new Map<number, Set<number>>();
  for (const copy of copies) {
    const was = from.paragraphs[copy.from]!.format.list?.override;
    const now = to.paragraphs[copy.to]!.format.list?.override;
    if (was === undefined || now === undefined) {
      continue;
    }
    found.set(was, (found.get(was) ?? new Set()).add(now));
  }
  // A list whose items went to more than one list is no one list.
  return new Map(
    [...found].flatMap(([was, now]) => (now.size === 1 ? [[was, [...now][0]!] as const] : [])),
  );
}

/**
 * A stretch whose lists the version before the change had go in as `lists` says they are in the
 * document it goes in, for a stretch made on another version than the one it came from.
 *
 * @param stretch - The stretch.
 * @param lists - The override in the document of each list of the version before, by its override.
 * @returns The stretch, with each list the document lacks to go in as a new list.
 */
export const keptIn = (stretch: DocumentStretch, lists: Map<number, number>): DocumentStretch => ({
  ...stretch,
  kept: stretch.kept.flatMap(({ override, as }) => {
    const there = lists.get(as);
    return there === undefined ? [] : [{ override, as: there }];
  }),
});

/**
 * A copy of `count` paragraphs of a document from `first`.
 *
 * @param document - The version the paragraphs are in.
 * @param first - The first paragraph's index.
 * @param count - How many paragraphs.
 * @param lists - The override in the version before the change of each list it shares with
 *   `document`, by its override in `document`, as `sharedLists` gives it.
 * @returns The stretch.
 */
export function stretchOf(
  document: DocumentText,
  first: number,
  count: number,
  lists: Map<number, number>,
): DocumentStretch {
  const { styleIds, lists: definitions, listOverrides, settings } = document;
  const open = openAt(document, first);
  const kept = [...lists].map(([override, as]) => ({ override, as }));
  return structuredClone({
    paragraphs: document.paragraphs.slice(first, first + count),
    styleIds,
    lists: definitions,
    listOverrides,
    kept,
    open: openIds(open, styleIds),
    after: openIds(openFrom(document, first, open, first + count), styleIds),
    edges: edgesOf(edgeOf(blockEdge(document, first)), edgeOf(blockEdge(document, first + count))),
    settings,
  });
}

/**
 * All of a document's paragraphs, to put in another document.
 *
 * @param document - The document that they are in.
 * @returns The stretch, each of whose lists goes in as a new list.
 */
export const wholeStretch = (document: DocumentText): DocumentStretch =>
  stretchOf(document, 0, document.paragraphs.length, new Map());

/** A style's index in a document. It lists it there if the document has not used it yet. */
function indexOfId(document: Pick<DocumentText, 'styleIds'>, id: string): number {
  const index = document.styleIds.indexOf(id);
  return index >= 0 ? index : document.styleIds.push(id) - 1;
}

/** Markup with its styles numbered as the document numbers them. */
function renumbered(document: DocumentText, styleIds: string[], nodes: MarkupNode[]): MarkupNode[] {
  return nodes.map((node) => {
    if (node.kind === 'style') {
      const index = indexOfId(document, styleIds[node.index]!);
      return { ...node, ...styleMarker(node.scope, index, node.closing, node.format) };
    }
    return 'content' in node
      ? { ...node, content: renumbered(document, styleIds, node.content) }
      : node;
  });
}

/** The override in the document a stretch goes in of one of its lists, when it has that list. */
const keptAs = (stretch: DocumentStretch, override: number) =>
  stretch.kept.find((each) => each.override === override)?.as;

/** Gives a document's list each deeper level that only the stretch's version of the list has. */
function addLevels(document: DocumentText, override: number, { levels }: ListDefinition): void {
  const own = listOf(document, override);
  own?.levels.push(...structuredClone(levels.slice(own.levels.length)));
}

/**
 * The override in a document for a list of a stretch: the document's own for a list the version
 * before the change had. Any other list goes in as a new list, once for all of the stretch's items
 * of it, in `added`.
 */
function adoptList(
  document: DocumentText,
  stretch: DocumentStretch,
  override: number,
  added: Map<number, number>,
): number {
  const list = listOf(stretch, override);
  // A paragraph can name a list its document does not define, which reads as no list at all.
  if (!list) {
    return override;
  }
  const kept = keptAs(stretch, override);
  if (kept !== undefined) {
    addLevels(document, kept, list);
    return kept;
  }
  const made = added.get(override);
  if (made !== undefined) {
    return made;
  }
  const id = Math.max(0, ...document.lists.map((each) => each.id)) + 1;
  const next = Math.max(0, ...document.listOverrides.map((entry) => entry.override)) + 1;
  document.lists.push({ ...structuredClone(list), id, templateId: id });
  document.listOverrides.push({ listId: id, count: 0, override: next });
  added.set(override, next);
  return next;
}

/**
 * A copy of a stretch's paragraph, numbered as the document numbers its styles and lists. A copy
 * that goes in a list the document had goes in `drawn`, to draw its marker as that list does.
 */
function adopted(
  document: DocumentText,
  stretch: DocumentStretch,
  paragraph: Paragraph,
  added: Map<number, number>,
  drawn: Set<Paragraph>,
) {
  const { list } = paragraph.format;
  const copy = structuredClone(paragraph);
  copy.content = renumbered(document, stretch.styleIds, copy.content);
  if (list) {
    copy.format.list = { ...list, override: adoptList(document, stretch, list.override, added) };
    if (keptAs(stretch, list.override) !== undefined) {
      drawn.add(copy);
    }
  }
  return copy;
}

function openIn(
  document: Pick<DocumentText, 'styleIds'>,
  { paragraph, character, heading }: OpenIds,
): Open {
  return {
    ...(paragraph === undefined ? {} : { paragraph: indexOfId(document, paragraph) }),
    ...(character === undefined ? {} : { character: indexOfId(document, character) }),
    ...(heading === undefined ? {} : { heading }),
  };
}

/**
 * The edge at an end of a stretch in the document that it goes in, which has `own` there. With
 * neither, each version made a block there, and the two stay two.
 */
const edgeNow = (given: StretchEdge | undefined, own: BlockEdge | undefined): BlockEdge =>
  (given?.isKept ? own : given?.edge) ?? given?.edge ?? own ?? 'apart';

/**
 * Puts a stretch in place of `count` paragraphs from `first`, with markers into and out of it.
 * Given `opens`, it takes what is open where `first` starts from that, and reads none of the
 * paragraphs before it.
 */
export function putStretch(
  document: DocumentText,
  first: number,
  count: number,
  stretch: DocumentStretch,
  opens?: OpenAt,
): void {
  if (cutsTable(document, first) || cutsTable(document, first + count)) {
    throw new EditError('Part of a table cannot change, only all of it.');
  }
  if (cutsNote(document, first) || cutsNote(document, first + count)) {
    throw new EditError(NOTE_ACROSS);
  }
  if (document.source === '') {
    document.settings = structuredClone(stretch.settings);
  }
  const near = openNear(document, first, opens);
  const before = near(first);
  const after = near(first + count);
  const [edgeBefore, edgeAfter] = [first, first + count].map((at) => blockEdge(document, at, near));
  const added = new Map<number, number>();
  const drawn = new Set<Paragraph>();
  const copied = stretch.paragraphs.map((paragraph) =>
    adopted(document, stretch, paragraph, added, drawn),
  );
  const last = copied.at(-1)!;
  const ended = first + count === document.paragraphs.length;
  document.paragraphs.splice(first, count, ...copied);
  const previous = document.paragraphs[first - 1];
  if (previous?.end.kind === 'document') {
    previous.end = { ...previous.end, kind: 'paragraph' };
  }
  const closing = ended ? 'document' : 'paragraph';
  // A table at the end of the document ends with its last row, which no paragraph follows.
  if (last.end.kind !== 'row' && (ended || last.end.kind === 'document')) {
    last.end = { ...last.end, kind: closing };
  }
  join(document, first, before, openIn(document, stretch.open), last.end.format);
  const at = first + copied.length;
  join(document, at, openIn(document, stretch.after), after, last.end.format);
  setBlockEdge(document, at, edgeNow(stretch.edges.after, edgeAfter), near);
  setBlockEdge(document, first, edgeNow(stretch.edges.before, edgeBefore), near);
  renumberLists(document, copied, drawn);
}

/** Some of a stretch's paragraphs, as a stretch of their own: `count` of them from `first`. */
export function partOfStretch(
  stretch: DocumentStretch,
  first: number,
  count: number,
): DocumentStretch {
  const start = openIn(stretch, stretch.open);
  const open = openFrom(stretch, 0, start, first);
  const end = first + count;
  const edgeAt = (at: number) =>
    edgeOf(blockEdge(stretch, at, (paragraph) => openFrom(stretch, 0, start, paragraph)));
  return {
    ...stretch,
    paragraphs: stretch.paragraphs.slice(first, end),
    open: openIds(open, stretch.styleIds),
    after: openIds(openFrom(stretch, first, open, end), stretch.styleIds),
    edges: edgesOf(
      first === 0 ? stretch.edges.before : edgeAt(first),
      end === stretch.paragraphs.length ? stretch.edges.after : edgeAt(end),
    ),
  };
}
