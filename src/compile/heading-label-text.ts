/** The reference label at the end of a heading's line, as text. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { Range } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';

/** The label at the end of a heading's line, before the hashes that close it. */
const LABEL_AT_END = / \[ref\d+\](?=[ \t]*#*[ \t]*$)/m;

/** Where the label of a heading's line is, where it has one. */
export function labelIn(line: string): Range | undefined {
  const found = LABEL_AT_END.exec(line);
  return found ? { start: found.index, end: found.index + found[0].length } : undefined;
}

/** The new text of a block of a compile, without the label that the compile gave its heading. */
export function withoutLabel(marked: BoundText, was: Range, text: string): string {
  const isLabelled = marked.marks
    .filter(ofKind('heading-label'))
    .some(({ start, end }) => was.start <= start && end <= was.end);
  const label = isLabelled ? labelIn(text) : undefined;
  return label ? text.slice(0, label.start) + text.slice(label.end) : text;
}
