/**
 * The headings with a line under them that start a section of a file, and that the project holds
 * inside the text of an item. A project has them where a person joined two items, or where its files
 * came in while such a heading started none. An ingest leaves the item as it is.
 */
import { markdownHeadings, sectionHeadings } from '../compile/heading-anchors.ts';
import type { MarkdownHeading } from '../compile/heading-anchors.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { ClassifiedSection, FolderClassification } from './classify-folder.ts';

/** What two headings that are the same have in common: the level and the words. */
const keyOf = ({ depth, text }: MarkdownHeading) => `${depth} ${text}`;

/** Each heading, with how many of the same stand before it. */
function numbered(headings: readonly MarkdownHeading[]): [string, MarkdownHeading][] {
  const counts = new Map<string, number>();
  return headings.map((heading) => {
    const key = keyOf(heading);
    const before = counts.get(key) ?? 0;
    counts.set(key, before + 1);
    return [`${before} ${key}`, heading];
  });
}

/**
 * The headings of a file with a line under them, each of which starts a section, in order.
 *
 * @param text - The file.
 * @param sections - Its sections, as the classification gives them.
 */
function underlinedStarts(
  text: string,
  sections: readonly Pick<ClassifiedSection, 'place'>[],
): MarkdownHeading[] {
  const starts = new Set(sections.map(({ place }) => place.start));
  // A heading with hashes is on one line.
  return markdownHeadings(text, true).filter(
    ({ start, end }) => starts.has(start) && text.slice(start, end).includes('\n'),
  );
}

/**
 * The lines of the headings that stand inside an item, from 1.
 *
 * @param text - The file.
 * @param starts - What `underlinedStarts` gives of it.
 * @param compiled - The file as the project compiles it.
 */
function linesInside(
  text: string,
  starts: readonly MarkdownHeading[],
  compiled: BoundText,
): number[] {
  const heads = new Set([...sectionHeadings(compiled).values()].map(({ start }) => start));
  const held = new Map(numbered(markdownHeadings(compiled.text, true)));
  const places = new Set(starts.map(({ start }) => start));
  return numbered(markdownHeadings(text, true)).flatMap(([key, { start }]) => {
    const same = places.has(start) ? held.get(key) : undefined;
    return same === undefined || heads.has(same.start)
      ? []
      : [text.slice(0, start).split('\n').length];
  });
}

/** What an ingest says of such headings in a file, with what to do. */
function insideWords(lines: readonly number[]): string {
  const [which, starts] =
    lines.length === 1
      ? [`the heading on line ${lines[0]} has a line under it and stands`, 'It starts']
      : [
          `${lines.length} headings have a line under them and stand, the first on line ${lines[0]},`,
          'Each starts',
        ];
  return `${which} inside the text of an item. ${starts} an item of its own in a file that is new. To give it one here, split the item in the project, right before the heading.`;
}

/**
 * What an ingest says of the headings of a file that start a section there and stand inside an item, or
 * nothing with none.
 *
 * @param classification - The classification, which has the file's sections.
 * @param name - The file's path from the folder.
 * @param text - The file.
 * @param compiles - Gives the file as the project compiles it. Most files have no such heading, and need
 *   no second compile.
 */
export async function headingsInside(
  { files }: Pick<FolderClassification, 'files'>,
  name: string,
  text: string,
  compiles: { marked(name: string): Promise<BoundText> },
): Promise<string[]> {
  const starts = underlinedStarts(text, files.find(({ file }) => file === name)?.sections ?? []);
  const lines = starts.length === 0 ? [] : linesInside(text, starts, await compiles.marked(name));
  return lines.length === 0 ? [] : [`${name}: ${insideWords(lines)}`];
}
