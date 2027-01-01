/**
 * The words of a text that comments are on, line by line. A comment that moves takes its link to other
 * words, in a document or in the edits that make a new item.
 */
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { cutNode, textLinks, withoutLinks } from '../rtf/text-links.ts';
import type { TextLink } from '../rtf/text-links.ts';
import type { Comment, DocumentText } from '../document/document.ts';
import { opensAt } from '../edit/edit-markers.ts';
import type { Inline, NewParagraph } from '../edit/edit-pieces.ts';
import type { ItemEdit } from '../edit/editable.ts';
import { withLinkOver } from '../edit/link-over.ts';
import type { Stretch } from './look-places.ts';

/** A footnote in the text of a line, which counts as no text. */
export interface LineNote {
  /** Where it stands in the line's text. */
  at: number;
  /** What it says. */
  text: string;
}

/** A line of text, with the links and the footnotes in it. */
export interface CommentLine {
  text: string;
  links: TextLink[];
  notes: LineNote[];
  /** The new item that takes it, where an edit adds it. */
  item?: string;
}

/** A comment's new place: words of a line. */
export interface CommentPlace extends Stretch {
  /** Which line of the text holds the words. */
  line: number;
  /** The comment's ID. */
  id: string;
  /** What the compile wrote for the comment right before or after the words, which goes out. */
  cut?: readonly Stretch[];
  /** The footnote right after the words that the comment is, which goes out. */
  note?: LineNote;
}

/** What a footnote in a text says. */
const noteText = (content: MarkupNode[]) => markupText(content).replaceAll(LINE_BREAK, '\n');

/** The footnotes in some nodes. */
function notesIn(nodes: readonly MarkupNode[]): LineNote[] {
  let at = 0;
  return nodes.flatMap((node) => {
    const from = at;
    at += markupText([node]).length;
    return node.kind === 'footnote' ? [{ at: from, text: noteText(node.content) }] : [];
  });
}

/** The lines of a document's text, one for each paragraph. */
export const documentLines = ({ paragraphs }: DocumentText): CommentLine[] =>
  paragraphs.map(({ content }) => ({
    text: markupText(content),
    links: textLinks(content),
    notes: notesIn(content),
  }));

/** Nodes without a stretch of their text. */
function withoutStretch(nodes: readonly MarkupNode[], { start, end }: Stretch): MarkupNode[] {
  let at = 0;
  return nodes.flatMap((node) => {
    const from = at;
    return cutNode(node, [start - from, end - from]).filter((part) => {
      const { length } = markupText([part]);
      const isIn = length > 0 && start <= at && at + length <= end;
      at += length;
      return !isIn;
    });
  });
}

/** Nodes without the first footnote that says a text at a place. */
function withoutNote(nodes: readonly MarkupNode[], note: LineNote): MarkupNode[] {
  let at = 0;
  let isOut = false;
  return nodes.filter((node) => {
    const isIt =
      !isOut && node.kind === 'footnote' && at === note.at && noteText(node.content) === note.text;
    isOut ||= isIt;
    at += markupText([node]).length;
    return !isIt;
  });
}

/** What goes out of a line for some places, from the last to the first, so that no cut moves another. */
const cutsOf = (places: readonly CommentPlace[]) =>
  places.flatMap(({ cut = [] }) => cut).toSorted((one, other) => other.start - one.start);

/** A document with a link to a comment over the words of each place, counted in its lines as they are. */
export function withCommentLinks(
  document: DocumentText,
  places: readonly CommentPlace[],
): DocumentText {
  const opens = opensAt(document);
  const paragraphs = [...document.paragraphs];
  for (const [line, own] of Map.groupBy(places, (each) => each.line)) {
    const held = paragraphs[line]!;
    // The links and the notes take no text, so each stands where the line has its words.
    const linked = own.reduce<MarkupNode[]>(
      (nodes, { start, end, id }) =>
        withLinkOver(nodes, { start, end, link: { kind: 'comment', id } }, opens[line]!),
      held.content,
    );
    const noted = own.flatMap(({ note }) => note ?? []).reduce(withoutNote, linked);
    paragraphs[line] = { ...held, content: cutsOf(own).reduce(withoutStretch, noted) };
  }
  return { ...document, paragraphs };
}

/** A document without its links to a comment at some places. */
export function withoutLinksAt(
  document: DocumentText,
  places: readonly Pick<CommentPlace, 'line' | 'start' | 'id'>[],
): DocumentText {
  const paragraphs = document.paragraphs.map((paragraph, line) => {
    const own = places.filter((each) => each.line === line);
    if (own.length === 0) {
      return paragraph;
    }
    let at = 0;
    const content = paragraph.content.flatMap((node) => {
      const start = at;
      at += markupText([node]).length;
      return withoutLinks(
        [node],
        (target) =>
          target.kind === 'comment' &&
          own.some((each) => each.start === start && each.id === target.id),
      );
    });
    return { ...paragraph, content };
  });
  return { ...document, paragraphs };
}

/** The pieces of a new paragraph. */
const piecesOf = ({ text }: Pick<NewParagraph, 'text'>): Inline[] =>
  typeof text === 'string' ? [{ text }] : text;

/** The paragraphs that an edit adds, in order. */
function paragraphsOf({ edit }: ItemEdit): Pick<NewParagraph, 'text'>[] {
  if (edit.kind === 'insert') {
    return edit.paragraphs;
  }
  // The table of a new item has new paragraphs alone.
  return edit.kind === 'table' ? edit.rows.flat(2).filter((each) => typeof each !== 'number') : [];
}

/** How much of its line's text a piece is. A note is none. */
const lengthOf = ({ note, text }: Inline) => (note === undefined ? text.length : 0);

/** The line that a new paragraph is. */
function lineOf(paragraph: Pick<NewParagraph, 'text'>): CommentLine {
  const line: CommentLine = { text: '', links: [], notes: [] };
  for (const piece of piecesOf(paragraph)) {
    const start = line.text.length;
    if (piece.note === 'footnote') {
      line.notes.push({ at: start, text: piece.text });
    }
    line.text += piece.note === undefined ? piece.text : '';
    if (piece.link !== undefined) {
      line.links.push({ start, end: line.text.length, link: piece.link });
    }
  }
  return line;
}

/** The lines that the edits of new items add, in the order of the edits. */
export const editLines = (edits: readonly ItemEdit[]): CommentLine[] =>
  edits.flatMap((each) =>
    paragraphsOf(each).map((paragraph) => ({ ...lineOf(paragraph), item: each.item })),
  );

/** Pieces with a link to a comment over the words of each place, without what the places cut. */
function linkedPieces(pieces: readonly Inline[], places: readonly CommentPlace[]): Inline[] {
  const cuts = cutsOf(places);
  const notes = places.flatMap(({ note }) => note ?? []);
  const edges = [...places, ...cuts].flatMap(({ start, end }) => [start, end]);
  let at = 0;
  return pieces.flatMap((piece): Inline[] => {
    const from = at;
    at += lengthOf(piece);
    if (piece.note !== undefined) {
      const goes = notes.findIndex((note) => note.at === from && note.text === piece.text);
      if (goes !== -1) {
        notes.splice(goes, 1);
      }
      return goes === -1 ? [piece] : [];
    }
    const inside = [...new Set(edges)]
      .filter((edge) => from < edge && edge < at)
      .toSorted((one, other) => one - other);
    return [from, ...inside].flatMap((begin, part): Inline[] => {
      if (cuts.some(({ start, end }) => start <= begin && begin < end)) {
        return [];
      }
      const text = piece.text.slice(begin - from, (inside[part] ?? at) - from);
      const place = places.find(({ start, end }) => start <= begin && begin < end);
      return [{ ...piece, text, ...(place ? { link: { kind: 'comment', id: place.id } } : {}) }];
    });
  });
}

/**
 * Edits of new items with a link to a comment over the words of each place, and with the comments. A
 * place's line is one of `editLines`.
 */
export function withLinkedEdits(
  edits: readonly ItemEdit[],
  places: readonly (CommentPlace & { comment: Comment })[],
): ItemEdit[] {
  const linked = edits.map((each) => structuredClone(each));
  const lines = linked.flatMap((each) =>
    paragraphsOf(each).map((paragraph) => ({ item: each.item, paragraph })),
  );
  const comments = new Map<string, ItemEdit>();
  for (const [line, own] of Map.groupBy(places, (each) => each.line)) {
    const { item, paragraph } = lines[line]!;
    paragraph.text = linkedPieces(piecesOf(paragraph), own);
    for (const { id, comment } of own) {
      comments.set(JSON.stringify([item, id]), { item, edit: { kind: 'comment', id, comment } });
    }
  }
  return [...linked, ...comments.values()];
}
