/**
 * The mark of an export that shows only a part of an item: which selector names the part, and what
 * stands around it. An import finds the place of the part again by it.
 */
import { z } from 'zod';
import { sealOf } from '../compile/item-compile.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { quoted } from '../git/shell-quote.ts';

/** The schema of the text on one side of a part: how many paragraphs, and their seal. */
const sideSchema = z.object({
  /** How many paragraphs of the item are on this side of the part. */
  paragraphs: z.number(),
  /** The seal of those paragraphs. */
  seal: z.string(),
});

/** The schema of a part's mark. */
export const itemPartSchema = z.object({
  /** The words of the selector that names the part, where the export had them. */
  selector: z.array(z.string()).optional(),
  /** The text before the part. */
  before: sideSchema,
  /** The text after the part. */
  after: sideSchema,
});

/** The mark of a part of an item in an export. */
export type ItemPart = z.infer<typeof itemPartSchema>;

const sideOf = (paragraphs: readonly WrittenParagraph[]) => ({
  paragraphs: paragraphs.length,
  seal: sealOf(paragraphs),
});

/**
 * The mark of the part that a form shows of an item.
 *
 * @param whole - All the paragraphs of the item.
 * @param shown - Where the part starts, and how many paragraphs it has.
 * @param selector - The words of the selector that names the part.
 */
export const partOf = (
  whole: readonly WrittenParagraph[],
  { first, count }: { first: number; count: number },
  selector?: readonly string[],
): ItemPart => ({
  ...(selector ? { selector: [...selector] } : {}),
  before: sideOf(whole.slice(0, first)),
  after: sideOf(whole.slice(first + count)),
});

/** Whether the text on each side of a part is in the item as the export read it. */
export function sidesKept({ before, after }: ItemPart, whole: readonly WrittenParagraph[]) {
  const end = whole.length - after.paragraphs;
  return {
    before: sealOf(whole.slice(0, before.paragraphs)) === before.seal,
    after: end >= before.paragraphs && sealOf(whole.slice(end)) === after.seal,
  };
}

/** A word that a shell takes as it is. */
const PLAIN_WORD = /^[\w:./=-]+$/;

/** A selector as a person writes it on a command line. */
export const selectorLine = (words: readonly string[]): string =>
  words.map((word) => (PLAIN_WORD.test(word) ? word : quoted(word))).join(' ');

/** The comment that holds the mark of a part in Markdown. */
const PART_COMMENT = /^<!-- part of (?<item>\S+): (?<part>.*) -->$/s;

/** How the comment of a part starts, however the rest of it reads. */
export const PART_START = /^<!-- part of /;

/** The comment for the mark of a part. Its JSON has no `>`, which could end the comment. */
export const partComment = (item: string, part: ItemPart): string =>
  `<!-- part of ${item}: ${JSON.stringify(part).replaceAll('>', String.raw`\u003e`)} -->`;

/** The mark of an item's part from its comment, or nothing where the comment is not as written. */
export function readPartComment(item: string, comment: string): ItemPart | undefined {
  const found = PART_COMMENT.exec(comment)?.groups;
  if (found?.item !== item) {
    return undefined;
  }
  try {
    return itemPartSchema.safeParse(JSON.parse(found.part!)).data;
  } catch {
    return undefined;
  }
}
