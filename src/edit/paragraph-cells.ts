/**
 * A paragraph's text as cells to line up: each character, link or note, with how it looks, and
 * the edits that change how a stretch of it looks.
 */
import type { DocumentEdit } from './editable.ts';
import type { Inline } from './edit-pieces.ts';
import { same } from '../rtf/rich-text.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';

/** The character styles that mean bold and italic in a project, when it has them. */
export type MarkStyles = Pick<StyleRoles, 'strong' | 'emphasis'>;

/**
 * A piece as bold and italic, whichever way it holds them. A form of the document shows these
 * two as looks, so a style that only means one reads as that look. It shows no superscript or
 * subscript, so its edits keep them.
 */
export function shownPiece(
  { style, script: _script, ...piece }: Inline,
  marks: MarkStyles,
): Inline {
  if (style === undefined) {
    return piece;
  }
  if (style === marks.strong) {
    return { ...piece, bold: true };
  }
  if (style === marks.emphasis) {
    return { ...piece, italic: true };
  }
  return { ...piece, style };
}

/**
 * A new piece in the style a look means here, in place of the look: a compile may drop a look. White
 * space keeps its look, since the marks that a style writes can't stand beside it.
 */
export function writtenPiece(piece: Inline, { strong, emphasis }: MarkStyles): Inline {
  const { bold, italic, ...rest } = piece;
  if (piece.style !== undefined || piece.text.trim() === '') {
    return piece;
  }
  if (bold && strong) {
    return { ...rest, style: strong, ...(italic ? { italic } : {}) };
  }
  if (italic && emphasis) {
    return { ...rest, style: emphasis, ...(bold ? { bold } : {}) };
  }
  return piece;
}

/** One character of a paragraph's text, a whole link's piece, or a whole note, with what it is. */
export interface Cell {
  /** What must match for it to be the same one. */
  key: string;
  text: string;
  look: Omit<Inline, 'text' | 'note' | 'size' | 'placeholder'>;
  /** Its look as one value, to compare. */
  seen: string;
  /** The character style it is really in, which `look` may show as bold or italic. */
  held: string | undefined;
  /** Where it is in the paragraph's text. A note has no length there. */
  offset: number;
  /** Which of the paragraph's pieces it is in. */
  piece: number;
  /** A note, and which piece of the paragraph it is. */
  note?: { piece: number; inline: Inline };
}

export function cellsOf(pieces: Inline[], marks: MarkStyles): Cell[] {
  let offset = 0;
  return pieces.flatMap((inline, piece): Cell[] => {
    const held = inline.style;
    const {
      text,
      note,
      size: _size,
      placeholder: _placeholder,
      ...look
    } = shownPiece(inline, marks);
    const { style, bold, italic, underline, strike, script, link } = look;
    const seen = JSON.stringify([style, !!bold, !!italic, !!underline, !!strike, script, link]);
    if (note) {
      const key = JSON.stringify(inline);
      return [{ key, text: '', look, seen, held, offset, piece, note: { piece, inline } }];
    }
    // Text in a link goes as one: words lined up across it would carry the link to other words.
    const parts = look.link ? [text] : Array.from(text);
    return parts.map((part) => {
      const key = look.link ? JSON.stringify([part, look.link]) : part;
      const cell = { key, text: part, look, seen, held, offset, piece };
      offset += part.length;
      return cell;
    });
  });
}

/** Cells as pieces of text, those that look the same in one, each in the style its look means. */
export function piecesOf(cells: Cell[], marks: MarkStyles): Inline[] {
  const pieces: Inline[] = [];
  for (const { text, look, note } of cells) {
    const last = pieces.at(-1);
    if (note) {
      pieces.push(note.inline);
    } else if (last && !last.note && same({ ...last, text: '' }, { ...look, text: '' })) {
      last.text += text;
    } else {
      pieces.push({ ...look, text });
    }
  }
  return pieces.map((piece) => writtenPiece(piece, marks));
}

/** A stretch of text that stayed, and whether it is in a style that only means a look. */
export interface Stretch {
  paragraph: number;
  start: number;
  end: number;
  held: string | undefined;
}

/** Bold and italic, each with the character style that means it, if the project has one. */
const markedLooks = ({ strong, emphasis }: MarkStyles) =>
  [
    { look: 'bold', style: strong },
    { look: 'italic', style: emphasis },
  ] as const;

/**
 * The character style that text is to be in, for its new look. A style that means a look goes with
 * it. A look that comes, or that the style that went gave, takes the style that means it.
 */
function styleNow(
  held: string | undefined,
  was: Cell['look'],
  now: Cell['look'],
  marks: MarkStyles,
): string | undefined {
  const style = was.style === now.style ? held : now.style;
  const means = markedLooks(marks);
  if (style !== undefined && !means.some((each) => each.style === style && !now[each.look])) {
    return style;
  }
  return means.find(({ look }) => now[look] && (held !== undefined || !was[look]))?.style;
}

/** What differs between two looks of the same text, as an edit to a stretch of it. */
export function lookEdits(
  { held, ...at }: Stretch,
  was: Cell['look'],
  now: Cell['look'],
  marks: MarkStyles,
): DocumentEdit[] {
  const edits: DocumentEdit[] = [];
  const style = styleNow(held, was, now, marks);
  if (style !== held) {
    edits.push({ kind: 'character', ...at, ...(style === undefined ? {} : { style }) });
  }
  for (const { look, style: means } of markedLooks(marks)) {
    const isGiven = (by: string | undefined) => means !== undefined && by === means;
    const had = !!was[look] && !isGiven(held);
    if (now[look] ? !had && !isGiven(style) : had) {
      edits.push({ kind: 'look', ...at, [look]: !!now[look] });
    }
  }
  if (!was.underline !== !now.underline) {
    edits.push({ kind: 'look', ...at, underline: !!now.underline });
  }
  if (!was.strike !== !now.strike) {
    edits.push({ kind: 'look', ...at, strike: !!now.strike });
  }
  return edits;
}
