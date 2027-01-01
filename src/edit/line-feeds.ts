/**
 * The line feeds in the text of an edit. No paragraph holds one: a line feed in RTF text ends the
 * paragraph where macOS reads it. So text that comes as a new paragraph is a paragraph for each of
 * its lines, and a line feed that goes inside a paragraph or a note is a line break, as Scrivener's
 * Insert > Break > Line Break writes it.
 */
import type { DocumentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { paragraphAt } from './edit-pieces.ts';
import type { Inline, NewParagraph } from './edit-pieces.ts';
import { noteAt } from './edit-styles.ts';
import type { TableParagraph } from './table-shape.ts';
import type { DocumentEdit } from './editable.ts';

/** Text with each line feed as a line break. */
const withLineBreaks = (text: string): string => text.replaceAll('\n', LINE_BREAK);

/** A paragraph's pieces with each line feed as a line break. */
export const brokenPieces = (pieces: Inline[]): Inline[] =>
  pieces.map((piece) => ({ ...piece, text: withLineBreaks(piece.text) }));

/** The text of an edit inside a paragraph, with each line feed as a line break. */
export const brokenText = (text: string | Inline[]): string | Inline[] =>
  typeof text === 'string' ? withLineBreaks(text) : brokenPieces(text);

/** Whether nodes of a document hold a line feed in their text. */
const holdsLineFeed = (nodes: MarkupNode[]): boolean => markupText(nodes).includes('\n');

/** A note's new text, with each line feed as a line break, unless the note holds a line feed already. */
export const noteLines = (note: MarkupNode[], text: string): string =>
  holdsLineFeed(note) ? text : withLineBreaks(text);

/** The text of new paragraphs, line by line. A note keeps its lines, as line breaks. */
function textLines(text: string | Inline[]): (string | Inline[])[] {
  if (typeof text === 'string') {
    return text.split('\n');
  }
  const lines: Inline[][] = [[]];
  for (const piece of text) {
    const [first, ...others] =
      piece.note === undefined ? piece.text.split('\n') : [withLineBreaks(piece.text)];
    lines.at(-1)!.push({ ...piece, text: first! });
    lines.push(...others.map((line) => [{ ...piece, text: line }]));
  }
  // A line that a line feed starts or ends holds no words, so it needs no piece.
  return lines.length === 1
    ? lines
    : lines.map((line) => line.filter((piece) => piece.note !== undefined || piece.text !== ''));
}

/** A paragraph to add as one paragraph for each line of its text, all with its style and its list. */
export const paragraphLines = <T extends Pick<NewParagraph, 'text'>>(paragraph: T): T[] =>
  textLines(paragraph.text).map((text) => ({ ...paragraph, text }));

/** A cell's paragraphs, with a new one as one paragraph for each line of its text. */
const cellLines = (cell: TableParagraph[]): TableParagraph[] =>
  cell.flatMap((each): TableParagraph[] =>
    typeof each === 'number' ? [each] : paragraphLines(each),
  );

/** How the lines of a cell's paragraphs line up, once each new one is a paragraph for each line. */
const cellSides = <T>(cell: TableParagraph[], sides: readonly T[] = []): (T | undefined)[] =>
  cell.flatMap((each, at) => cellLines([each]).map(() => sides[at]));

/**
 * An edit whose text holds no line feed. Pieces that take the place of others, and the text of a note,
 * keep theirs where the paragraph or the note in the document holds one already, since such an edit
 * has text that stays.
 */
export function withoutLineFeeds(edit: DocumentEdit, document: DocumentText): DocumentEdit {
  switch (edit.kind) {
    case 'insert':
      return { ...edit, paragraphs: edit.paragraphs.flatMap(paragraphLines) };
    case 'replace':
      return { ...edit, text: brokenText(edit.text) };
    case 'inlines':
      return holdsLineFeed(paragraphAt(document, edit.paragraph).content)
        ? edit
        : { ...edit, text: brokenPieces(edit.text) };
    case 'note':
      return {
        ...edit,
        text: noteLines(
          noteAt(paragraphAt(document, edit.paragraph), edit.paragraph, edit.piece).content,
          edit.text,
        ),
      };
    case 'table':
      return {
        ...edit,
        rows: edit.rows.map((row) => row.map(cellLines)),
        ...(edit.alignments && {
          alignments: edit.rows.map((row, at) =>
            row.map((cell, column) => cellSides(cell, edit.alignments![at]?.[column])),
          ),
        }),
      };
    default:
      return edit;
  }
}
