/** A changed block of a file, in the form that the compile writes. */
import { placeholdersIn, withValues } from './filled-text.ts';
import type { FilledPiece } from './filled-text.ts';
import { wordPlaces } from './text-words.ts';
import type { Word } from './text-words.ts';

/** How many words two texts share at their start, and at their end after that. */
function sharedWords(was: readonly Word[], now: readonly Word[]): { start: number; end: number } {
  const shortest = Math.min(was.length, now.length);
  let start = 0;
  while (start < shortest && was[start]!.word === now[start]!.word) {
    start += 1;
  }
  let end = 0;
  while (end < shortest - start && was.at(-1 - end)!.word === now.at(-1 - end)!.word) {
    end += 1;
  }
  return { start, end };
}

/** A part of a text. */
export type Part = [start: number, end: number];

/** Where the line of a word ends, where only marks stand after the word there. */
function lineEndAfter(text: string, words: readonly Word[], at: number): number | undefined {
  const end = text.indexOf('\n', words[at]!.end);
  return end >= 0 && end < words[at + 1]!.start ? end : undefined;
}

/** Where the line of a word starts, where only marks stand before the word there. */
function lineStartBefore(text: string, words: readonly Word[], at: number): number | undefined {
  const start = text.lastIndexOf('\n', words[at]!.start) + 1;
  return start > words[at - 1]!.end ? start : undefined;
}

/** The parts where some lines of one text stand at a place of the other: lines of the file, or of the compile. */
const partsOf = (lines: Part, at: number, areNew: boolean): { cut: Part; put: Part } =>
  areNew ? { cut: [at, at], put: lines } : { cut: lines, put: [at, at] };

/**
 * The whole lines that came or went between the words that both texts have. The marks that end the line
 * before them, or start the line after them, stay, such as those of code or a link, since the texts can
 * write them in two ways.
 */
function wholeLines(
  compiled: string,
  was: readonly Word[],
  file: string,
  now: readonly Word[],
  { start, end }: { start: number; end: number },
): { cut: Part; put: Part } | undefined {
  const shared = start + end;
  const isNew = was.length === shared;
  const [text, words] = isNew ? [file, now] : [compiled, was];
  const [other, others] = isNew ? [compiled, was] : [file, now];
  if (shared === 0 || others.length > shared || words.length === shared) {
    return undefined;
  }
  const next = words.length - end;
  if (start === 0) {
    const to = lineStartBefore(text, words, next);
    return to === undefined ? undefined : partsOf([0, to], 0, isNew);
  }
  const from = lineEndAfter(text, words, start - 1);
  const to = end === 0 ? text.length : lineEndAfter(text, words, next - 1);
  const at = end === 0 ? other.length : lineEndAfter(other, others, start - 1);
  return from === undefined || to === undefined || at === undefined
    ? undefined
    : partsOf([from, to], at, isNew);
}

/**
 * The end of a line that came or went after the words of that line that both texts have: from the space
 * before it to the end of the line. The next word stands on a line of its own, so the end of the line
 * goes with no space of that one. The marks that end the words before it stay, as in `wholeLines`.
 */
function endOfLine(
  compiled: string,
  was: readonly Word[],
  file: string,
  now: readonly Word[],
  { start, end }: { start: number; end: number },
): { cut: Part; put: Part } | undefined {
  const isNew = now.length > was.length;
  const [text, words] = isNew ? [file, now] : [compiled, was];
  const [other, others] = isNew ? [compiled, was] : [file, now];
  if (start === 0 || end === 0 || others.length > start + end || words.length === others.length) {
    return undefined;
  }
  const before = text.slice(words[start - 1]!.end, words[start]!.start);
  const space = before.search(/\s/);
  const to = lineEndAfter(text, words, words.length - end - 1);
  const at = lineEndAfter(other, others, start - 1);
  return space < 0 || before.includes('\n') || to === undefined || at === undefined
    ? undefined
    : partsOf([words[start - 1]!.end + space, to], at, isNew);
}

/**
 * The part of each text that the words of the other change: the text between the first and the last
 * word that differ. Where words only came or went, the space to the next word, or from the one
 * before, comes or goes with them.
 */
export function changedParts(compiled: string, file: string): { cut: Part; put: Part } {
  const [was, now] = [wordPlaces(compiled), wordPlaces(file)];
  const { start, end } = sharedWords(was, now);
  const shared = { start, end };
  const lines =
    wholeLines(compiled, was, file, now, shared) ?? endOfLine(compiled, was, file, now, shared);
  if (lines !== undefined) {
    return lines;
  }
  const takesPlace = Math.min(was.length, now.length) > start + end;
  const place = (text: string, words: readonly Word[]): Part => {
    if (takesPlace) {
      return [words[start]!.start, words.at(-1 - end)!.end];
    }
    if (end > 0) {
      return [words[start]!.start, words.at(-end)!.start];
    }
    return start > 0 ? [words[start - 1]!.end, words.at(-1)!.end] : [0, text.length];
  };
  return { cut: place(compiled, was), put: place(file, now) };
}

/** A block of the compiled file with the words that the file changed in it. */
export interface PatchedBlock {
  /** As the compile writes it, with the value of each placeholder that did not change. */
  compiled: string;
  /** The same, with each placeholder as the file has it. */
  written: string;
}

/**
 * A block of the compiled file with the words that the file changed in it. So the rest keeps the form
 * that the compile writes.
 *
 * @param compiled - The block as the compile writes it.
 * @param file - The block of the file that takes its place.
 * @param filled - The compiled block in pieces, where it has the value of a placeholder.
 */
export function patched(
  compiled: string,
  file: string,
  filled: readonly FilledPiece[] = [{ text: compiled }],
): PatchedBlock {
  // The file has a placeholder as the project has it, or the value that a compile wrote there.
  const held = new Set(placeholdersIn(file).map(({ text }) => text));
  const pieces = filled.map((piece) =>
    piece.value === undefined || held.has(piece.text) ? piece : { text: piece.value },
  );
  const written = pieces.map(({ text }) => text).join('');
  const { cut, put } = changedParts(written, file);
  const between = file.slice(...put);
  return {
    written: written.slice(0, cut[0]) + between + written.slice(cut[1]),
    compiled:
      withValues(written.slice(0, cut[0]), pieces) +
      withValues(between, withinCut(pieces, cut)) +
      withValues(written.slice(cut[1]), withinCut(pieces, [cut[1], written.length])),
  };
}

/** The pieces that stand in a part of their text. */
function withinCut(pieces: readonly FilledPiece[], [start, end]: Part): FilledPiece[] {
  let at = 0;
  return pieces.filter(({ text }) => {
    const from = at;
    at += text.length;
    return start <= from && at <= end;
  });
}
