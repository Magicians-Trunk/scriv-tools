/** The lines and the blocks of a file that a layout writes after an item, apart from the item's own. */
import type { RootContent } from 'mdast';
import type { FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { spanOf } from './typed-places.ts';
import type { FormLines } from './written-marks.ts';

/** Whether a block is in an item's own text, and not in what a layout or a separator writes. */
export function isItemText(
  { from }: FileReading,
  sections: readonly ClassifiedSection[],
  node: RootContent,
): boolean {
  const start = spanOf(node).start + from;
  return sections.some(({ text }) => text !== undefined && text.start <= start && start < text.end);
}

/** Whether a block is in the text that a layout writes after an item. */
export const isAfterText = (
  { from }: FileReading,
  sections: readonly ClassifiedSection[],
  node: RootContent,
): boolean =>
  sections.some(
    ({ place, text }) =>
      text !== undefined &&
      text.end <= spanOf(node).start + from &&
      spanOf(node).start + from < place.end,
  );

/** Whether a block ends in the text that a layout writes after an item. */
export const endsInLayout = (
  { from }: FileReading,
  sections: readonly ClassifiedSection[],
  node: RootContent,
): boolean =>
  sections.some(
    ({ place, text }) =>
      text !== undefined &&
      text.end < spanOf(node).end + from &&
      spanOf(node).end + from <= place.end,
  );

/** The lines of each form but those in the text that a layout writes after an item. */
export function withoutLayoutText(
  { from, lineStarts }: FileReading,
  sections: readonly ClassifiedSection[],
  forms: FormLines,
): FormLines {
  const isOwn = (line: number) => {
    const start = lineStarts[line - 1]! + from;
    return !sections.some(({ place, text }) => text && text.end < start && start < place.end);
  };
  return Object.fromEntries(
    Object.entries(forms).map(([form, lines]) => [form, lines?.filter(isOwn)]),
  );
}

/**
 * The lines of a file, each up to the end of the item's own text on it. A line of the text that a
 * layout writes after an item is empty.
 */
export const ownLines = (
  { body, from, lineStarts }: FileReading,
  sections: readonly ClassifiedSection[],
): string[] =>
  body.split('\n').map((line, at) => {
    const start = lineStarts[at]! + from;
    const cut = sections.find(
      ({ text, place }) => text && text.end < start + line.length && start < place.end,
    );
    return cut ? line.slice(0, Math.max(cut.text!.end - start, 0)) : line;
  });
