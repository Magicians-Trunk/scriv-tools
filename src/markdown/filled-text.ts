/**
 * A text of the compile beside the same text with its placeholders as the project has them. A file
 * that came in holds a placeholder as it stands, where the compile writes its value. So a second
 * ingest reads a placeholder as the same as itself or its own value, and as no other text.
 */
import { parsePlaceholders } from '../compile/placeholder-syntax.ts';

/** A placeholder in a text, with the backslashes before it, and where it stands. */
export interface PlacedPlaceholder {
  text: string;
  start: number;
  end: number;
}

/** A piece of a text: plain text, or a placeholder as the project has it, with its value. */
export interface FilledPiece {
  text: string;
  /** What the compile writes for it. None for plain text. */
  value?: string;
}

/** Each placeholder of a text that is in no other placeholder. */
export const placeholdersIn = (text: string): PlacedPlaceholder[] =>
  parsePlaceholders(text).flatMap((piece) => {
    if (piece.kind === 'text') {
      return [];
    }
    const start = piece.start - piece.slashes;
    return [{ text: text.slice(start, piece.end), start, end: piece.end }];
  });

/** A text in pieces: the plain text around each placeholder, and the placeholders. */
function piecesOf(text: string): { text: string; isPlaceholder: boolean }[] {
  const placeholders = placeholdersIn(text);
  const starts = [0, ...placeholders.map(({ end }) => end)];
  return starts.flatMap((from, at) => {
    const next = placeholders[at];
    return [
      { text: text.slice(from, next?.start), isPlaceholder: false },
      ...(next ? [{ text: next.text, isPlaceholder: true }] : []),
    ];
  });
}

/**
 * What stands in a text between some fixed texts, which start it, end it and stand in it in their
 * order. Each is at the first place that it can be. None where they do not stand so.
 */
function valuesBetween(fixed: readonly string[], text: string): string[] | undefined {
  const last = text.length - fixed.at(-1)!.length;
  if (!text.startsWith(fixed[0]!) || !text.endsWith(fixed.at(-1)!)) {
    return undefined;
  }
  const values: string[] = [];
  let from = fixed[0]!.length;
  for (const each of fixed.slice(1, -1)) {
    const at = text.indexOf(each, from);
    if (at === -1) {
      return undefined;
    }
    values.push(text.slice(from, at));
    from = at + each.length;
  }
  return from > last ? undefined : [...values, text.slice(from, last)];
}

/**
 * The pieces of a compiled text, from the same text with its placeholders as written. None where it
 * has no placeholder, or where the two differ in other text.
 */
export function filledPieces(written: string, compiled: string): FilledPiece[] | undefined {
  const pieces = piecesOf(written);
  const fixed = pieces.flatMap(({ text, isPlaceholder }) => (isPlaceholder ? [] : [text]));
  const values = pieces.length > 1 ? valuesBetween(fixed, compiled) : undefined;
  return (
    values &&
    pieces.map(({ text, isPlaceholder }) =>
      isPlaceholder ? { text, value: values.shift()! } : { text },
    )
  );
}

/** Whether a text is the pieces, with each placeholder as written or as its value. */
export function isFilledText(pieces: readonly FilledPiece[], text: string): boolean {
  // Where the pieces so far can end. Two ways to the same place are one.
  let ends = new Set([0]);
  for (const { text: written, value = written } of pieces) {
    ends = new Set(
      [...ends].flatMap((at) =>
        [written, value]
          .filter((each) => text.startsWith(each, at))
          .map((each) => at + each.length),
      ),
    );
  }
  return ends.has(text.length);
}

/** A text with each placeholder that `pieces` has too, in their order, as its value. */
export function withValues(text: string, pieces: readonly FilledPiece[]): string {
  let filled = '';
  let from = 0;
  let next = 0;
  for (const { text: placeholder, start, end } of placeholdersIn(text)) {
    const at = pieces.findIndex(
      (piece, place) => place >= next && piece.value !== undefined && piece.text === placeholder,
    );
    if (at !== -1) {
      filled += text.slice(from, start) + pieces[at]!.value!;
      from = end;
      next = at + 1;
    }
  }
  return filled + text.slice(from);
}
