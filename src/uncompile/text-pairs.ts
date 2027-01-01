/** Which new Markdown file a compiled file that went can be, by their texts, with no word of git. */
import { copiesIn, GIT_MODES, renamePairs } from '../git/file-likeness.ts';
import type { DiffSide, FileCopies, FileMove } from '../git/file-likeness.ts';

/** How much of a file has to be in another for it to be the same page, in percent. */
const LEAST_LIKE = 30;

const encoder = new TextEncoder();

/** The files as the two sides of a diff, whose texts tell which are the same. */
const sidesOf = (texts: ReadonlyMap<string, string>): DiffSide[] =>
  [...texts].map(([path, text]) => ({
    path,
    bytes: encoder.encode(text),
    oid: text,
    mode: GIT_MODES.file,
  }));

/** What the texts of some files say of where each went. */
export interface TextPairs {
  /** Each file that went, with the new file that its text is most like. */
  pairs: FileMove[];
  /** The files with one text, where more than one went or came. */
  copies: FileCopies[];
}

/**
 * Pairs files that went with files that came, by their texts.
 *
 * @param gone - The text of each file that went, by its path.
 * @param came - The text of each file that came, by its path.
 */
export function textPairs(
  gone: ReadonlyMap<string, string>,
  came: ReadonlyMap<string, string>,
): TextPairs {
  const [old, now] = [sidesOf(gone), sidesOf(came)];
  const copies = copiesIn(old, now);
  const copied = new Set(copies.flatMap(({ from, to }) => [...from, ...to]));
  const single = (sides: DiffSide[]) => sides.filter(({ path }) => !copied.has(path));
  return { pairs: renamePairs(single(old), single(now), { likeness: LEAST_LIKE }), copies };
}
