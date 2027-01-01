/** The lists of a project's texts, as Scrivener's editor shows them. */
import { writesNumber } from '../src/document/grouping.ts';
import type { DocumentText } from '../src/document/document.ts';
import { markupText } from '../src/rtf/markup.ts';
import { indexBinder } from '../src/project/project.ts';
import { modelOf } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** A list item in Scrivener's editor. */
interface ShownItem {
  /** Its marker, such as `2.` or a bullet. */
  marker: string;
  /** How deep it sits, from 0. */
  level: number;
  /** The place of its list among the text's lists, by the first item of each, from 0. */
  list: number;
  /** Its number in its list, as the editor counts it, or none where its level has a bullet. */
  number: number | undefined;
  /** The number that a compile gives it, or none for a bullet. */
  compiled: number | undefined;
  /** Its words. */
  words: string;
}

/** The items of a text's lists, in order. */
function shownItems({ paragraphs, lists, listOverrides }: DocumentText): ShownItem[] {
  const own = new Map<number, number[]>();
  let run: { numbered: boolean; count: number }[] = [];
  return paragraphs.flatMap(({ format, marker, content }) => {
    const { list } = format;
    if (list === undefined || marker === undefined) {
      run = [];
      return [];
    }
    const { level, override } = list;
    const { listId } = listOverrides.find((each) => each.override === override)!;
    const numbered = writesNumber(lists.find(({ id }) => id === listId)!.levels[level]!);
    // The editor counts each list on its own, and a level starts over under the level above.
    const counts = own.get(override) ?? [];
    counts.length = level + 1;
    counts[level] = (counts[level] ?? 0) + 1;
    own.set(override, counts);
    // The compile counts each level through a run of items, while its kind stays.
    const count = run[level]?.numbered === numbered ? run[level].count + 1 : 1;
    run[level] = { numbered, count };
    return [
      {
        marker: marker
          .map(({ text }) => text)
          .join('')
          .trim(),
        level,
        list: [...own.keys()].indexOf(override),
        number: numbered ? counts[level] : undefined,
        compiled: numbered ? count : undefined,
        words: markupText(content),
      },
    ];
  });
}

/** The items of the lists of each text of a project, in binder order. */
export async function listItems(project: Blank): Promise<ShownItem[]> {
  const { project: read, documents } = await modelOf(project, 'GitHub');
  const texts = [...indexBinder(read.binder).byId.keys()].map((id) => documents.promises.text(id));
  return (await Promise.all(texts)).flatMap(shownItems);
}

/** Each item as a line: its level's indent, its marker and its words. */
export const listLines = (items: readonly ShownItem[]): string[] =>
  items.map(({ marker, level, words }) => `${'    '.repeat(level)}${marker} ${words}`);

/** The items whose marker, or whose number in their list, is not the number that the file has. */
export const misnumbered = (items: readonly ShownItem[]): ShownItem[] =>
  items.filter(
    ({ marker, number, compiled }) =>
      number !== compiled || (number !== undefined && !marker.includes(String(number))),
  );
