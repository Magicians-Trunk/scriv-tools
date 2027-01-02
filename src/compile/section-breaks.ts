/**
 * The line breaks that a compile writes between two sections. Such a break ends no paragraph, so
 * Markdown reads the last words of one section and the first of the next as one block. A compile that
 * goes back to its items keeps the two apart, by an empty line that takes as many characters.
 */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { HARD_BREAK } from './section-layout.ts';

/** The empty line in the place of a line break, with a space so that it takes as many characters. */
export const PARTED_BREAK = '\n \n';

/** A model whose compile keeps two sections apart where a line break alone stands between them. */
export const withSectionsApart = <Model extends Pick<ScrivenerModel, 'format'>>(
  model: Model,
): Model => ({ ...model, format: { ...model.format, sectionsApart: true } });

/** The places of a compile where an empty line stands in the place of a line break. */
const partedBreaks = ({ text, marks }: BoundText) =>
  marks
    .filter(ofKind('format'))
    .filter(({ start, end }) => text.slice(start, end).startsWith(PARTED_BREAK));

/** Whether a compile keeps two sections apart that a line break alone stands between. */
export const hasPartedBreaks = (marked: BoundText): boolean => partedBreaks(marked).length > 0;

/** The text of a compile with each line break between two sections as the files have it. */
export function withLineBreaks(marked: BoundText): string {
  let [written, from] = ['', 0];
  for (const { start } of partedBreaks(marked)) {
    written += marked.text.slice(from, start) + HARD_BREAK;
    from = start + PARTED_BREAK.length;
  }
  return written + marked.text.slice(from);
}
