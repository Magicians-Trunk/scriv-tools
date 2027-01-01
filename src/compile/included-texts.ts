/** The parts of a text that documents included in it bring in. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { IncludedText } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';

/** A part of a text that one include brings in. */
export interface IncludedPart {
  /** The include. */
  of: IncludedText;
  /** The offset in the text where it starts. */
  start: number;
  /** The offset in the text just past its end. */
  end: number;
}

/** The parts of a text that includes bring in, each inner one before the one around it. */
export function includedParts({ marks }: BoundText): IncludedPart[] {
  const open: { of: IncludedText; start: number }[] = [];
  const parts: IncludedPart[] = [];
  for (const { of, edge, start } of marks.filter(ofKind('include'))) {
    if (edge === 'open') {
      open.push({ of, start });
    } else {
      parts.push({ of, start: open.pop()!.start, end: start });
    }
  }
  return parts;
}

/**
 * The include that brings in the text from `start` to `end`, the innermost one where there are more.
 *
 * @param text - The text.
 * @param start - The offset where the range starts.
 * @param end - The offset just past its end.
 */
export const includeAt = (text: BoundText, start: number, end: number): IncludedText | undefined =>
  includedParts(text).find((part) => part.start <= start && end <= part.end)?.of;
