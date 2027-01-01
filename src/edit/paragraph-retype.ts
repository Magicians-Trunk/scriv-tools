/** Paragraphs retyped as lines of plain text, each with the looks of what stayed. */
import { alignParagraphs } from '../compare/align.ts';
import { matches } from '../compare/diff.ts';
import type { Inline } from './edit-pieces.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { plainText } from '../compare/text-compare.ts';

/** A paragraph's characters, each with the piece it is in, and its notes by the character after. */
function charactersOf(text: Inline[]) {
  const characters: { value: string; piece: number }[] = [];
  const notes = new Map<number, number[]>();
  text.forEach((piece, at) => {
    if (piece.note) {
      notes.set(characters.length, [...(notes.get(characters.length) ?? []), at]);
    } else {
      for (const value of piece.text) {
        characters.push({ value, piece: at });
      }
    }
  });
  return { characters, notes };
}

/**
 * A paragraph retyped as a line of plain text. Each character that stayed keeps its piece's look,
 * and one typed takes the look of the character before it, but not its link. Every note stays
 * where it was.
 */
function retyped(paragraph: WrittenParagraph, line: string): WrittenParagraph {
  if (plainText(paragraph.text) === line) {
    return paragraph;
  }
  const { characters, notes } = charactersOf(paragraph.text);
  const typed = Array.from(line);
  const placed: { value: string; piece: number; typed?: true }[] = [];
  let noted = 0;
  const notesTo = (position: number) => {
    for (; noted <= position; noted += 1) {
      for (const piece of notes.get(noted) ?? []) {
        placed.push({ value: '', piece });
      }
    }
  };
  let b = 0;
  const gap = (oldEnd: number, newEnd: number) => {
    notesTo(oldEnd - 1);
    const look = placed.findLast(({ value }) => value !== '')?.piece ?? characters[oldEnd]?.piece;
    for (const value of typed.slice(b, newEnd)) {
      placed.push({ value, piece: look ?? -1, typed: true });
    }
  };
  for (const match of matches(
    characters.map(({ value }) => value),
    typed,
  )) {
    gap(match.a, match.b);
    for (let at = match.a; at < match.a + match.length; at += 1) {
      notesTo(at);
      placed.push(characters[at]!);
    }
    b = match.b + match.length;
  }
  gap(characters.length, typed.length);
  notesTo(characters.length);
  const text: Inline[] = [];
  let last: string | undefined;
  for (const { value, piece, typed: added } of placed) {
    const { link: _link, ...held } = paragraph.text[piece] ?? { text: '' };
    const kept = paragraph.text[piece];
    const key = `${piece}${added ? '+' : ''}`;
    if (kept?.note) {
      text.push(kept);
    } else if (key === last) {
      text.at(-1)!.text += value;
    } else {
      text.push({ ...(added ? held : kept), text: value });
    }
    last = kept?.note ? undefined : key;
  }
  return { ...paragraph, text };
}

/**
 * Paragraphs as lines of plain text change them: each line paired with a paragraph, as
 * `paragraphEdits` pairs them, keeps that paragraph's style and the looks of what stayed. A new
 * line is its text alone, which goes in as the document has text there.
 */
export function retypedParagraphs(before: WrittenParagraph[], lines: string[]): WrittenParagraph[] {
  const after: WrittenParagraph[] = [];
  let a = 0;
  let b = 0;
  const pair = (oldEnd: number, newEnd: number) => {
    for (; b < newEnd; a += 1, b += 1) {
      const line = lines[b]!;
      after.push(
        a < oldEnd ? retyped(before[a]!, line) : { text: line === '' ? [] : [{ text: line }] },
      );
    }
    a = oldEnd;
  };
  for (const { was, now } of alignParagraphs(
    before.map(({ text }) => plainText(text)),
    lines,
  )) {
    if (was === undefined || now === undefined) {
      continue;
    }
    pair(was, now);
    pair(was + 1, now + 1);
  }
  pair(before.length, lines.length);
  return after;
}
