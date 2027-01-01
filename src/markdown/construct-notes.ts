/** What the review says of a block that a project holds otherwise than its file does, or as raw markup. */
import type { RootContent } from 'mdast';
import { joinedRun } from './character-runs.ts';
import type { FileReading, FoundConstruct } from './classify-constructs.ts';
import { startStyle } from './found-styles.ts';

/** The line of the body, from 1, that a place in the file is on. */
export const lineNumber = ({ body, from }: FileReading, start: number) =>
  body.slice(0, start - from).split('\n').length;

/** What the review says of a block that comes in as raw markup, since the project would join it. */
const staysApart = (read: FileReading, words: FoundConstruct) =>
  `Line ${lineNumber(read, words.construct.place.start) + read.linesBefore} starts the style ${startStyle(words)} again right after text in it. A project can't hold the two apart, so that text comes in as raw markup.`;

/**
 * Why a block comes in as raw markup, for the review, where a project would join two texts in one style.
 *
 * @param read - The file.
 * @param placed - The constructs of the block.
 * @param again - The paragraph that starts a style again right after a run of it, if any.
 */
export function whyApart(
  read: FileReading,
  placed: readonly FoundConstruct[],
  again: FoundConstruct | undefined,
): Pick<FoundConstruct, 'note'> {
  if (again !== undefined) {
    return { note: staysApart(read, again) };
  }
  const run = joinedRun(placed);
  if (run === undefined) {
    return {};
  }
  const line = lineNumber(read, run.place.start) + read.linesBefore;
  return {
    note: `Line ${line} has two texts in the style ${run.style.style} side by side. A project can't hold the two apart, so that text comes in as raw markup.`,
  };
}

/** What the review says of a paragraph that starts a style again right after a run of it. */
export const joinsRun = (read: FileReading, line: number, style: string) =>
  `Line ${line + read.linesBefore} starts the style ${style} again right after text in it. So the compile writes the text of that style once, around both.`;

/** What the review says of a block whose style keeps it out of raw markup. */
export const losesMeaning = (read: FileReading, node: RootContent) =>
  `Line ${node.position!.start.line + read.linesBefore} holds Markdown that a project can't keep in its style, or that joins the block beside it. So the compile writes other Markdown there.`;
