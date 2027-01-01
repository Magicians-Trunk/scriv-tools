/**
 * The footnotes that move between two items, or into a new document, as two halves: the change that takes the marker out of
 * one item, and the change that puts it in the other. Both map back, or neither does. With one
 * alone, the project would hold the footnote twice, or lose it.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { ofItem, ownerOf } from './compiled-changes.ts';
import type { CompiledChange } from './compiled-changes.ts';
import type { NoMapBack } from './no-map-back.ts';

/** Footnotes that moved: the marker that each had, by its new one. */
export type MovedNotes = ReadonlyMap<string, string>;

/** Whether a change takes out the marker `old`, or puts in the marker `marker`. */
function half(compiled: BoundText, markdown: string, { was, now }: CompiledChange) {
  const before = was === undefined ? '' : compiled.text.slice(was.start, was.end);
  const after = now === undefined ? '' : markdown.slice(now.start, now.end);
  return ([marker, old]: readonly [string, string]) => ({
    takes: before.includes(old) && !after.includes(old),
    puts: after.includes(marker),
  });
}

/** Whether a half of one of the footnotes is among some changes. */
export const holdsHalf = (
  compiled: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  notes: MovedNotes,
): boolean =>
  changes.some((change) =>
    [...notes].map(half(compiled, markdown, change)).some(({ takes, puts }) => takes || puts),
  );

/** Whether a change stays out of the project, with no fix that a person can pick. */
export const isRefused = (reasons: readonly NoMapBack[] | undefined): boolean =>
  reasons !== undefined &&
  !reasons.some(
    (each) =>
      (each.reason === 'renamed-or-new' && each.tie !== undefined) ||
      (each.reason === 'section-gone' && each.fixes.length > 0),
  );

/**
 * The footnotes that moved between two items of which only one half maps back.
 *
 * @param compiled - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The file's changes.
 * @param noMapBack - Why each change that cannot map back cannot.
 * @param moved - The footnotes that moved.
 * @param made - The new document that each change makes, by its place, where one does.
 */
export function halvesApart(
  compiled: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  moved: MovedNotes,
  made: ReadonlyMap<CompiledChange, number>,
): { notes: MovedNotes; placeheld: Set<string> } {
  const homeOf = (change: CompiledChange) => made.get(change) ?? ownerOf(change.part);
  const blocks = changes.filter(({ part }) => part.kind !== 'footnote');
  const notes = new Map<string, string>();
  const placeheld = new Set<string>();
  for (const note of moved) {
    const from = blocks.find((each) => half(compiled, markdown, each)(note).takes);
    const to = blocks.find((each) => half(compiled, markdown, each)(note).puts);
    if (
      from !== undefined &&
      to !== undefined &&
      homeOf(from) !== homeOf(to) &&
      isRefused(noMapBack.get(from)) !== isRefused(noMapBack.get(to))
    ) {
      notes.set(...note);
      if ([from, to].some((each) => byPlaceholder(noMapBack.get(each)))) {
        placeheld.add(ownerOf(from.part)!).add(ownerOf(to.part)!);
      }
    }
  }
  return { notes, placeheld };
}

/** Whether a change stays out because of a placeholder's words. */
const byPlaceholder = (reasons: readonly NoMapBack[] | undefined) =>
  reasons?.some(({ reason }) => reason === 'placeholder-words') === true;

/** Why the changes to an item's text or footnotes that stay out of the project stay out. */
const textReasons = (item: string, noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>) =>
  [...noMapBack].flatMap(([change, reasons]) =>
    ofItem(change, item) && change.part.kind !== 'title' ? reasons : [],
  );

/**
 * The items of a paragraph or a note with placeholders that moved between two items, of which only
 * one half maps back: the item whose half maps back, which goes back too.
 *
 * @param takes - The items that each item's text takes a paragraph or a note from.
 * @param noMapBack - Why each change that cannot map back cannot.
 * @returns Those items, and the items of each such move whose half a placeholder's words refuse.
 */
export function takenApart(
  takes: ReadonlyMap<string, ReadonlySet<string>>,
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
): { items: Set<string>; placeheld: Set<string> } {
  const items = new Set<string>();
  const placeheld = new Set<string>();
  for (const [to, froms] of takes) {
    for (const from of froms) {
      const refused = [to, from].filter((item) => textReasons(item, noMapBack).length > 0);
      if (refused.length === 1) {
        items.add(refused[0] === to ? from : to);
        if (byPlaceholder(textReasons(refused[0]!, noMapBack))) {
          placeheld.add(to).add(from);
        }
      }
    }
  }
  return { items, placeheld };
}
