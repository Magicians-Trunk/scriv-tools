/** The marks of the settings that shape compiled text, in a compile that keeps them. */
import type { Shaper } from '../rtf/shaper.ts';
import { BoundText } from '../rtf/bound-text.ts';

/**
 * A text with a mark for each setting that shaped it.
 *
 * @param content - The text.
 * @param shapers - The settings. None in a compile that keeps no shapers, which gives the text back.
 * @param isAround - The settings hold the whole text together, and wrote none of its empty lines.
 */
export const shapedBy = (
  content: BoundText,
  shapers: readonly Shaper[] | undefined = [],
  isAround = false,
): BoundText =>
  shapers.length === 0
    ? content
    : new BoundText(content.text, [
        ...content.marks,
        ...shapers.map((by) => ({
          kind: 'shaped' as const,
          start: 0,
          end: content.text.length,
          by,
          ...(isAround ? { isAround } : {}),
        })),
      ]);
