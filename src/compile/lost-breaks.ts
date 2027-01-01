/** The line breaks between two sections that a file has otherwise than its compile. */
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { alignedFile, isBetween } from './file-sections.ts';
import type { AlignedFile } from './file-sections.ts';
import { GAPS } from './placed-lines.ts';
import { hasPartedBreaks } from './section-breaks.ts';

/** A line break of the format that the file has no more. */
export interface LostBreak {
  /** The line break in the compile. Where the file joins the two sections, it goes with their lines. */
  was: BlockPlace;
  /** What the file has in its place. */
  now: BlockPlace;
  /** Whether the file has the first words of the section below in the last line of the one above. */
  isJoin: boolean;
}

/** What the file has in the place of one line break, if it is there no more and the text around it is. */
function lostBreak({ was, now, steps }: AlignedFile, at: number): LostBreak | undefined {
  const step = steps[at]!;
  if (
    step.kind !== 'gone' ||
    was[step.was]!.words !== GAPS.lineBreak ||
    !isBetween(was[step.was]!)
  ) {
    return undefined;
  }
  const [above, below] = [was[step.was - 1]!, was[step.was + 1]!];
  const join = steps.find(
    (each) =>
      each.kind === 'changed' &&
      (each.was === step.was - 1 || each.was === step.was + 1) &&
      now[each.now]!.words.startsWith(above.words) &&
      now[each.now]!.words.endsWith(below.words),
  );
  if (join !== undefined && 'now' in join) {
    return { was: { start: above.start, end: below.end }, now: now[join.now]!, isJoin: true };
  }
  const before = steps.slice(0, at).findLast((each) => 'now' in each);
  const next = steps.slice(at + 1);
  const end = next.findIndex((each) => 'was' in each && isBetween(was[each.was]!));
  const after = next.slice(0, end < 0 ? undefined : end).find((each) => 'now' in each);
  return before === undefined || after === undefined
    ? undefined
    : {
        was: was[step.was]!,
        now: { start: now[before.now]!.end, end: now[after.now]!.start },
        isJoin: false,
      };
}

/**
 * The line breaks between two sections that the file has no more, where it has the text around them.
 *
 * @param compiled - The compile, with its sections apart.
 * @param markdown - The file, as `withPartedBreaks` gives it.
 */
export function lostBreaks(compiled: BoundText, markdown: string): LostBreak[] {
  if (!hasPartedBreaks(compiled)) {
    return [];
  }
  const aligned = alignedFile(compiled, markdown);
  return aligned.steps.flatMap((_, at) => lostBreak(aligned, at) ?? []);
}
