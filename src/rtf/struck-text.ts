/** Struck-through text, which the compile deletes when its options say to. */
import type { MarkupNode } from './markup.ts';
import { parseParagraphs } from './markup-reader.ts';
import { markupRuns } from './markup-runs.ts';
import { isDrawn } from './rich-text.ts';
import type { CharacterFormat } from './rich-text.ts';

/**
 * A document's paragraphs with their struck-through text deleted, as Scrivener deletes it: before it
 * reads its own markup. So markup that is struck through goes too, a span whose ends are struck
 * through leaves its text in place, and what is left of markup struck through in part is text.
 */
export function struckOut(paragraphs: MarkupNode[][]): MarkupNode[][] {
  return parseParagraphs(
    paragraphs.map((nodes) => markupRuns(nodes).filter(({ format }) => !isDrawn(format.strike))),
  );
}

/** Whether text in a run's formatting is struck through, in a format that writes the marks for it. */
export const struckIn = (
  { strike }: CharacterFormat,
  { writesStruck }: { writesStruck?: boolean },
): { struck?: true } => (writesStruck === true && isDrawn(strike) ? { struck: true } : {});
