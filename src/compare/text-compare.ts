/** The comparison of text and pieces of text. */
import type { Inline } from '../edit/edit-pieces.ts';

/** How many characters two texts start with in common. */
export function commonStart(a: string, b: string): number {
  let at = 0;
  while (at < a.length && at < b.length && a[at] === b[at]) {
    at += 1;
  }
  return at;
}

/** How many characters two texts end with in common, past the first `after` of each. */
export function commonEnd(a: string, b: string, after: number): number {
  let at = 0;
  while (
    at < a.length - after &&
    at < b.length - after &&
    a[a.length - 1 - at] === b[b.length - 1 - at]
  ) {
    at += 1;
  }
  return at;
}

/**
 * The text pieces read as, which notes are no part of.
 *
 * @param text - The pieces.
 * @returns Their text joined, without each note.
 */
export const plainText = (text: Inline[]) =>
  text
    .filter(({ note }) => note === undefined)
    .map((inline) => inline.text)
    .join('');

/** The words an edit's text says, as text alone or as pieces. */
export const wordsOf = (text: string | Inline[]) =>
  typeof text === 'string' ? text : plainText(text);

/** The first line at which two texts differ, counted from 1, and what each holds there, if any. */
export interface TextDifference {
  /** The line, counted from 1. */
  line: number;
  /** The old text's line there. None when the old text ends before it. */
  was?: string;
  /** The new text's line there. None when the new text ends before it. */
  now?: string;
}

/**
 * Where a text first differs from another, line by line. Nothing when they are the same.
 *
 * @param was - The old text.
 * @param now - The new text.
 * @returns The first line that differs and what each text holds there. `undefined` when the
 *   texts are the same.
 */
export function firstDifference(was: string, now: string): TextDifference | undefined {
  if (was === now) {
    return undefined;
  }
  const before = was.split('\n');
  const after = now.split('\n');
  const differs = before.findIndex((line, index) => line !== after[index]);
  const at = differs < 0 ? before.length : differs;
  return {
    line: at + 1,
    ...(at < before.length ? { was: before[at]! } : {}),
    ...(at < after.length ? { now: after[at]! } : {}),
  };
}
