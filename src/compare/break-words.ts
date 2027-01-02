/**
 * The words of the versions of a document, for the splits and the joins that a merge shares: where each
 * word stands, and the one word that it can be in another version.
 */
import type { DocumentText } from '../document/document.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import { textTokens } from './align.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';

/** A version of a document, with its paragraphs read. */
export interface Version {
  text: DocumentText;
  faces: ParagraphFace[];
}

/** A word, or a mark of punctuation, of a version: where it stands. */
export interface Token {
  text: string;
  /** Its place among the words of the version. */
  place: number;
  paragraph: number;
  start: number;
  end: number;
  /** How many notes and pictures of its paragraph stand before it. */
  notes: number;
}

/** Two words of one version side by side, with the place between them. */
export type Gap = readonly [Token, Token];

/** The two sides of a merge. */
export const CHANGED = ['ours', 'theirs'] as const;

export type Side = (typeof CHANGED)[number];

/** How many ends of paragraphs stand between two words. */
export const endsBetween = (one: Token, other: Token) => other.paragraph - one.paragraph;

/** The words at the two sides of each end of a paragraph, where no space stands beside it. */
export function wordsAcross(faces: readonly ParagraphFace[]): [string, string][] {
  const ends = textTokens(faces.map(({ read }) => plainText(read.text)));
  return ends.slice(1).flatMap((next, at): [string, string][] => {
    const [last, first] = [ends[at]!.at(-1), next[0]];
    return last?.trim() && first?.trim() ? [[last, first]] : [];
  });
}

/**
 * The words of some paragraphs and their notes, in order. A word that `cuts` has is two, as a paragraph
 * can end inside it in another version.
 */
export function tokensOf(
  faces: readonly ParagraphFace[],
  cuts: ReadonlyMap<string, string[]>,
): Token[] {
  const texts = textTokens(faces.map(({ read }) => plainText(read.text)));
  const tokens: Token[] = [];
  for (const [paragraph, pieces] of texts.entries()) {
    const notes = notesAt(faces[paragraph]!.read.text);
    const { length } = notes;
    let end = 0;
    const add = (text: string, start: number, past: number, before: number) =>
      tokens.push({ text, place: tokens.length, paragraph, start, end: past, notes: before });
    const addNotes = (to: number) => {
      while (notes[0] && notes[0].at <= to) {
        const before = length - notes.length;
        const { text, at } = notes.shift()!;
        add(text, at, at, before);
      }
    };
    for (const text of pieces.flatMap((piece) => cuts.get(piece) ?? [piece])) {
      const start = end;
      end += text.length;
      addNotes(start);
      if (text.trim() !== '') {
        add(text, start, end, length - notes.length);
      }
    }
    addNotes(end);
  }
  return tokens;
}

/** Each note and picture of a paragraph, by where it stands in the paragraph's text. */
function notesAt(text: readonly Inline[]) {
  let at = 0;
  return text.flatMap((piece) => {
    if (piece.note !== undefined) {
      return [{ at, text: JSON.stringify([piece.note, piece.text]) }];
    }
    at += piece.text.length;
    return [];
  });
}

/**
 * The most pairs of words that `soleMatches` compares, so that two long texts take no more memory than a
 * picture does. Longer runs of changed paragraphs share nothing.
 */
const PAIR_LIMIT = 4_000_000;

/**
 * The match of each word of a first list in a second one, where each way to match the most words in order
 * gives it that one match. None for any other word, and for each word of two lists that are too long.
 */
export function soleMatches(a: readonly Token[], b: readonly Token[]): (Token | undefined)[] {
  const sole = a.map((): Token | undefined => undefined);
  const width = b.length + 1;
  if (a.length * width > PAIR_LIMIT) {
    return sole;
  }
  // The most words that match before two places, and after them.
  const before = new Uint16Array((a.length + 1) * width);
  const after = new Uint16Array((a.length + 1) * width);
  for (const [i, { text }] of a.entries()) {
    for (const [j, other] of b.entries()) {
      const at = i * width + j;
      before[at + width + 1] =
        text === other.text ? before[at]! + 1 : Math.max(before[at + width]!, before[at + 1]!);
    }
  }
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const at = i * width + j;
      after[at] =
        a[i]!.text === b[j]!.text
          ? after[at + width + 1]! + 1
          : Math.max(after[at + width]!, after[at + 1]!);
    }
  }
  const most = after[0]!;
  for (const [i, { text }] of a.entries()) {
    const row = i * width;
    const found: Token[] = [];
    let isSkipped = most === before[row + b.length]! + after[row + width + b.length]!;
    for (const [j, other] of b.entries()) {
      const at = row + j;
      isSkipped ||= most === before[at]! + after[at + width]!;
      if (text === other.text && most === before[at]! + 1 + after[at + width + 1]!) {
        found.push(other);
      }
    }
    if (found.length === 1 && !isSkipped) {
      [sole[i]] = found;
    }
  }
  return sole;
}
