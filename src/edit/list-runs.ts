/**
 * Which items beside each other are one list. A compile numbers the items of a run by their place
 * in it, and Scrivener's editor numbers each list by itself. So the items that a compile counts as one list
 * are one list of the document, and those it counts apart are lists apart.
 */
import type { DocumentText } from '../document/document.ts';
import { writesNumber } from '../document/grouping.ts';
import type { ListDefinition, ListLevel } from '../rtf/rich-text.ts';
import { renumberLists } from './edit-lists.ts';
import type { Paragraph } from './edit-markers.ts';
import { startsCell } from './edit-places.ts';

/** An item of a document's list. */
interface Item {
  paragraph: Paragraph;
  override: number;
  level: number;
}

/**
 * The items that a compile counts as one list, in order: those side by side at the top level that all
 * number, or all have bullets, each with the deeper items under it.
 */
type ListRun = Item[];

/** How a document's lists stand to its runs. */
export interface ListRuns {
  /** The numbered lists that hold items in more than one run. */
  shared: ReadonlySet<number>;
  /** The lists side by side in one run, each two as `pairOf` names them. */
  beside: ReadonlySet<string>;
}

/** Two lists side by side, by their overrides, in order. */
const pairOf = (one: number, other: number) => `${one} ${other}`;

/** The list that an override names, where the document defines it. */
function definitionOf(
  { lists, listOverrides }: Pick<DocumentText, 'lists' | 'listOverrides'>,
  override: number,
): ListDefinition | undefined {
  const entry = listOverrides.find((each) => each.override === override);
  return lists.find(({ id }) => id === entry?.listId);
}

/** Whether a level numbers, or has a bullet. None where the list has no such level. */
const numbers = (level: ListLevel | undefined) => level && writesNumber(level);

/** Whether a list numbers its top items. Bullets look the same in one list as in two. */
const isNumberedList = (document: DocumentText, override: number): boolean =>
  numbers(definitionOf(document, override)!.levels[0]) === true;

/** The runs of a document's list items. A run stays in one cell of a table, or outside any. */
function runsOf(document: DocumentText): ListRun[] {
  const runs: ListRun[] = [];
  let run: ListRun | undefined;
  let numbered: boolean | undefined;
  for (const [at, paragraph] of document.paragraphs.entries()) {
    const { list } = paragraph.format;
    if (startsCell(document, at)) {
      run = undefined;
    }
    const definition = list && paragraph.marker && definitionOf(document, list.override);
    if (!list || !definition) {
      run = undefined;
      continue;
    }
    const isNumbered = numbers(definition.levels[0]);
    if (
      run === undefined ||
      (list.level === 0 && numbered !== undefined && isNumbered !== numbered)
    ) {
      run = [];
      runs.push(run);
      numbered = undefined;
    }
    if (list.level === 0) {
      numbered = isNumbered;
    }
    run.push({ paragraph, ...list });
  }
  return runs;
}

/** The lists of a run's top items, in order. */
const listsIn = (run: ListRun): number[] => [
  ...new Set(run.filter(({ level }) => level === 0).map(({ override }) => override)),
];

/** The lists beside each other in a run, as `pairOf` names them. */
function pairsIn(run: ListRun): string[] {
  const lists = run.filter(({ level }) => level === 0).map(({ override }) => override);
  return lists.flatMap((override, at) =>
    at === 0 || lists[at - 1] === override ? [] : [pairOf(lists[at - 1]!, override)],
  );
}

/**
 * How a document's lists stand to its runs, before a change.
 *
 * @param document - The document.
 */
export function listRuns(document: DocumentText): ListRuns {
  const runs = runsOf(document);
  const seen = new Set<number>();
  const shared = new Set<number>();
  for (const override of runs.flatMap(listsIn)) {
    if (seen.has(override) && isNumberedList(document, override)) {
      shared.add(override);
    }
    seen.add(override);
  }
  return { shared, beside: new Set(runs.flatMap(pairsIn)) };
}

/** Adds a copy of a list to a document, which starts from 1, and gives its override. */
function copyOf(document: DocumentText, override: number): number {
  const { levels, ...list } = structuredClone(definitionOf(document, override)!);
  const id = Math.max(...document.lists.map((each) => each.id)) + 1;
  const next = Math.max(...document.listOverrides.map((each) => each.override)) + 1;
  document.lists.push({
    ...list,
    id,
    templateId: id,
    levels: levels.map((level) => ({ ...level, startAt: 1 })),
  });
  document.listOverrides.push({ listId: id, count: 0, override: next });
  return next;
}

/**
 * Puts items in a list. The list gets each deeper level that it lacks, as the items' own list has it.
 * A deeper item stays in its own list where the two differ in what that level writes.
 */
function putIn(document: DocumentText, items: readonly Item[], override: number): Paragraph[] {
  const { levels } = definitionOf(document, override)!;
  return items.flatMap((item) => {
    const from = definitionOf(document, item.override)!.levels;
    levels.push(...structuredClone(from.slice(levels.length, item.level + 1)));
    if (numbers(levels[item.level]) !== numbers(from[item.level])) {
      return [];
    }
    item.override = override;
    item.paragraph.format = {
      ...item.paragraph.format,
      list: { override, level: item.level },
    };
    return [item.paragraph];
  });
}

/**
 * Makes the lists that a change put side by side in one run one list, and parts a numbered list
 * whose items it put in more than one run. Lists that stood so before the change stay as they were.
 *
 * @param document - The document after the change, changed in place.
 * @param before - How its lists stood before the change.
 */
export function alignLists(document: DocumentText, before: ListRuns): void {
  const moved: Paragraph[] = [];
  const used = new Set<number>();
  for (const run of runsOf(document)) {
    const move = (from: number, to: number) =>
      moved.push(
        ...putIn(
          document,
          run.filter(({ override }) => override === from),
          to,
        ),
      );
    for (const override of listsIn(run)) {
      if (
        used.has(override) &&
        isNumberedList(document, override) &&
        !before.shared.has(override)
      ) {
        move(override, copyOf(document, override));
      }
    }
    for (const override of listsIn(run).slice(1)) {
      const items = run.filter(({ level }) => level === 0);
      const beside = items[items.findIndex((item) => item.override === override) - 1]!.override;
      if (!before.beside.has(pairOf(beside, override))) {
        move(override, beside);
      }
    }
    listsIn(run).forEach((override) => used.add(override));
  }
  renumberLists(document, moved, new Set(moved));
}

/**
 * Whether a change put lists side by side in one run, or a numbered list in more than one run. The
 * person who made it set the lists so.
 */
export function partsLists(was: DocumentText, now: DocumentText): boolean {
  const [before, after] = [listRuns(was), listRuns(now)];
  return after.shared.size > before.shared.size || after.beside.size > before.beside.size;
}
