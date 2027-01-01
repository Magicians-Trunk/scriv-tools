/**
 * A document's paragraphs as a reader sees them, which is what a comparison compares: their words,
 * formatting and looks, and nothing of how the file writes them.
 */
import type { DocumentText } from '../document/document.ts';
import { readOne, readParagraphs } from '../edit/edit-pieces.ts';
import type { Inline, ReadParagraph, Styles } from '../edit/edit-pieces.ts';
import type { Open } from '../edit/edit-markers.ts';
import type { TablePlace } from '../edit/edit-places.ts';
import { keepsWithNext } from '../edit/keep-with-next.ts';
import { blockEdges } from '../edit/style-blocks.ts';
import type { BlockEdge } from '../edit/style-blocks.ts';
import { inFace } from '../rtf/font-faces.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { placeholderText } from '../compile/placeholder-syntax.ts';
import { same } from '../rtf/rich-text.ts';
import { canonical } from '../rtf/canonical.ts';
import type { CharacterFormat, ParagraphFormat } from '../rtf/rich-text.ts';
import { plainText } from './text-compare.ts';

/** A run of a paragraph's text in one formatting, with what else it holds as written. */
export interface LookRun {
  /** How many characters the run takes. */
  length: number;
  /** How they look. */
  format: CharacterFormat;
  /** What else it holds as written, such as a picture or where a link opens, compared whole. */
  held?: unknown;
}

/** The runs of a markup node's text, each with its formatting. */
function nodeLookRuns(node: MarkupNode): LookRun[] {
  switch (node.kind) {
    case 'style':
    case 'tag':
      return [];
    case 'link':
      return runsOf(node.content);
    case 'footnote':
    case 'preserved':
      return runsOf(node.content);
    case 'annotation':
      return [{ length: 0, format: {}, held: node.opening }, ...runsOf(node.content)];
    case 'picture':
      return [{ length: 1, format: node.format, held: node.picture }];
    case 'image':
      return [{ length: 1, format: node.format, held: node.source }];
    case 'text':
      return [{ length: node.text.length, format: node.format }];
    case 'placeholder':
      return [{ length: placeholderText(node).length, format: node.format }];
    default:
      return [{ length: 1, format: node.format }];
  }
}

/** Runs of nodes' text: every part of them, as a list with no markers. */
function runsOf(nodes: readonly MarkupNode[]): LookRun[] {
  return nodes.flatMap(nodeLookRuns);
}

/**
 * Formatting as a reader sees it: a link's field writes the link, off is the same as unset, and
 * bold or italic is in its face whether the RTF names the face or sets `\b` on the regular one.
 */
function seenFormat(written: CharacterFormat): CharacterFormat {
  const { field: _field, bold, italic, ...format } = inFace(written, []);
  return { ...format, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) };
}

/** Runs of what a reader sees, those that look the same as one. */
function looksOf(nodes: readonly MarkupNode[]): LookRun[] {
  const looks: LookRun[] = [];
  for (const { format: written, ...run } of runsOf(nodes)) {
    const format = seenFormat(written);
    const last = looks.at(-1);
    if (last && last.held === undefined && run.held === undefined && same(last.format, format)) {
      last.length += run.length;
    } else {
      looks.push({ ...run, format });
    }
  }
  return looks;
}

/** A paragraph as a reader sees it, whatever writes it. */
export interface ParagraphFace {
  /** The paragraph as read. */
  read: ReadParagraph;
  /** Its paragraph formatting. */
  format: ParagraphFormat;
  /** Its text's runs, those that look the same as one. */
  looks: LookRun[];
  /** The text and notes that say two paragraphs read the same. */
  words: string;
  /** Whether it stays on the page of the next paragraph. */
  keeps: boolean;
  /** All of it, to compare. */
  whole: string;
  /** How it stands to the paragraph before it, where the two are in one paragraph style. */
  edge?: BlockEdge;
  /** It goes on the block of a style, or the list, that the paragraph before it is in. */
  goesOn?: true;
}

/** The pieces of a text that are notes. */
export const notesOf = (text: Inline[]) => text.filter(({ note }) => note !== undefined);

/** Pieces with those that look alike side by side as one, however their text came to be split. */
function joined(text: Inline[]): Inline[] {
  const pieces: Inline[] = [];
  for (const piece of text) {
    const last = pieces.at(-1);
    const alike = last && same({ ...last, text: '' }, { ...piece, text: '' });
    if (alike && piece.note === undefined) {
      last.text += piece.text;
    } else {
      pieces.push({ ...piece });
    }
  }
  return pieces;
}

/** A paragraph as a reader sees it, from how it reads. */
function faceOf(document: DocumentText, read: ReadParagraph): ParagraphFace {
  const { paragraph, style, level, text, list, cell } = read;
  const { list: _list, table: _table, ...format } = document.paragraphs[paragraph]!.format;
  const looks = looksOf(document.paragraphs[paragraph]!.content);
  const place = cell && [cell.row, cell.column, cell.part];
  const notes = notesOf(text).map(({ note, text: held }) => [note, held]);
  const words = JSON.stringify([plainText(text), notes]);
  const keeps = keepsWithNext(document.paragraphs[paragraph]!);
  const whole = canonical([style, level, keeps, joined(text), list, place, format, looks]);
  return { read, format, looks, words, keeps, whole };
}

/** Whether a paragraph is an item of the list that the one before it is an item of. */
function isNextItem({ paragraphs }: DocumentText, at: number): boolean {
  const list = paragraphs[at]!.format.list?.override;
  return list !== undefined && list === paragraphs[at - 1]?.format.list?.override;
}

/** Each paragraph of a document as a reader sees it. */
export function documentFaces(project: Styles, document: DocumentText): ParagraphFace[] {
  const edges = blockEdges(document);
  return readParagraphs(project, document).map((read, at) => {
    const edge = edges[at];
    const goesOn = edge === 'joined' || (edge === undefined && isNextItem(document, at));
    return {
      ...faceOf(document, read),
      ...(edge && { edge }),
      ...(goesOn && { goesOn }),
    };
  });
}

/**
 * One paragraph of a document as a reader sees it, from what is open where it starts and its place
 * in a table, which the caller knows without a read of the paragraphs before it.
 */
export const paragraphFace = (
  project: Styles,
  document: DocumentText,
  at: number,
  { open, cell }: { open: Open; cell?: TablePlace },
) => faceOf(document, readOne(project, document, at, cell, {}, open));
