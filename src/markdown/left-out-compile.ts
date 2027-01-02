/**
 * The compile of the project with each item that it leaves out and that a file can hold, where an item in
 * the Trash goes after the one whose text stands above its own in the file.
 */
import { alignedLines } from '../compile/aligned-lines.ts';
import type { CompiledFile } from '../compile/compile-files.ts';
import { isBetween } from '../compile/file-sections.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import { linesIn, placedLines, withoutNumbers } from '../compile/placed-lines.ts';
import type { FileLine, PlacedLine } from '../compile/placed-lines.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { draftFolder, findItem, flatten, indexBinder } from '../project/project.ts';
import type { BinderIndex } from '../project/project.ts';
import type { HeldReading } from './block-words.ts';
import { FileCompiles } from './file-compiles.ts';
import { withLeftOut } from './left-out-model.ts';
import type { ItemPlace } from './left-out-model.ts';
import type { LeftOutItem } from './left-out-parts.ts';
import { withoutHashes } from './unsure-lines.ts';

/** What the read of the files goes by. */
export interface Reading {
  model: EditingModel;
  /** The model that compiles the project. */
  compiling: ScrivenerModel;
  /** The custom field that holds each path. */
  field: string;
  held: HeldReading;
}

/** The places where an item can go to compile right after another, from the deepest. */
function placesAfter(
  index: BinderIndex,
  id: string,
  isTaken: (item: BinderItem) => boolean,
): ItemPlace[] {
  const places: ItemPlace[] = [{ by: id, isUnder: true }];
  let item: BinderItem | undefined = findItem(index, id);
  while (
    item !== undefined &&
    item.type !== 'DraftFolder' &&
    flatten([item]).findLast((each) => each.id === id || isTaken(each))!.id === id
  ) {
    places.push({ by: item.id, isUnder: false });
    item = index.parents.get(item);
  }
  return places;
}

/** The lines of a compile, with the lines of some items after each of its sections. */
interface TriedLines {
  lines: PlacedLine[];
  /** The item above each section that the items were put in as, by the number of the section. */
  above: Map<number, string | undefined>;
}

/** Puts the lines of some items after each section of a compile, and before the first. */
function triedLines(
  was: readonly PlacedLine[],
  items: readonly (readonly PlacedLine[])[],
): TriedLines {
  const lines: PlacedLine[] = [];
  const above = new Map<number, string | undefined>();
  const between = was.find((line) => isBetween(line));
  let number = 0;
  const putAfter = (item: string | undefined) => {
    for (const own of items) {
      // The line break of the format stands between two sections, but before no title.
      if (between !== undefined && item !== undefined && !own[0]!.isTitle) {
        lines.push({ ...between, section: (number += 1) });
      }
      number += 1;
      above.set(number, item);
      lines.push(...own.map((line) => ({ ...line, section: number })));
    }
  };
  putAfter(undefined);
  for (const [at, line] of was.entries()) {
    const isNew = at === 0 || was[at - 1]!.section !== line.section;
    number += isNew ? 1 : 0;
    lines.push({ ...line, section: number });
    if (line.item !== undefined && was[at + 1]?.section !== line.section) {
      putAfter(line.item);
    }
  }
  return { lines, above };
}

/** What a layout writes before a title, with no heading level and with each number the same. */
const withoutPlace = (before: string) => withoutNumbers(withoutHashes(before));

/**
 * An item's lines, with its title as the file has it, at any heading level and with any number. So is the
 * line that its layout starts with a number.
 */
function atLevelOf(now: readonly FileLine[], own: readonly PlacedLine[]): PlacedLine[] {
  return own.map((line) => {
    const title = line.words.slice(line.before.length);
    const before = withoutPlace(line.before);
    const isNumbered = withoutNumbers(line.layout) !== line.layout;
    const has =
      (line.isTitle || isNumbered) &&
      now.find(
        ({ words }) =>
          words.endsWith(title) &&
          withoutPlace(words.slice(0, words.length - title.length)) === before,
      );
    return has ? { ...line, words: has.words } : line;
  });
}

/** What the file says of the items that have no place in the compile. */
interface FoundItems {
  /** Where each goes whose text the file has. */
  places: Map<string, ItemPlace>;
  /** The lines of each other one that writes something. */
  placeless: Map<string, readonly PlacedLine[]>;
}

/**
 * The places of the items that the compile can't take where they are, such as those in the Trash. Each
 * goes after the item whose text stands above its own in the file.
 */
async function foundPlaces(
  reading: Reading,
  name: string,
  { was, now }: Pick<AlignedFile, 'was' | 'now'>,
  {
    ids,
    held,
    taken,
  }: {
    ids: readonly string[];
    /** The items that the compile leaves out and that have a place. */
    held: ReadonlySet<string>;
    taken: ReadonlySet<string>;
  },
): Promise<FoundItems> {
  const { compiling, field } = reading;
  const { project } = compiling;
  const draft: ItemPlace = { by: draftFolder(project).id, isUnder: true };
  const atStart = new Map(ids.map((id) => [id, draft]));
  const compiles = new FileCompiles(await withLeftOut(compiling, new Set(ids), atStart), field);
  const lines = placedLines(await compiles.marked(name));
  const owns = ids
    .map((id) =>
      atLevelOf(
        now,
        lines.filter(({ item }) => item === id),
      ),
    )
    .filter(({ length }) => length > 0);
  const tried = triedLines(was, owns);
  const steps = alignedLines(tried.lines, now, new Set([...held, ...ids]));
  const index = indexBinder(project.binder);
  const places = new Map<string, ItemPlace>();
  for (const step of steps) {
    const line = step.kind === 'same' ? tried.lines[step.was]! : undefined;
    const id = line?.item;
    if (
      line === undefined ||
      id === undefined ||
      line.isBreak ||
      !tried.above.has(line.section) ||
      places.has(id)
    ) {
      continue;
    }
    const above = tried.above.get(line.section);
    const isTaken = (item: BinderItem) => taken.has(item.id);
    const all = above === undefined ? [draft] : placesAfter(index, above, isTaken);
    const title = owns.find(([first]) => first!.item === id)!.find(({ isTitle }) => isTitle);
    places.set(id, all[1] ?? all[0]!);
    for (const place of title === undefined ? [] : all) {
      const at = await withLeftOut(compiling, new Set([id]), new Map([[id, place]]));
      const written = placedLines(await new FileCompiles(at, field).marked(name));
      if (written.some(({ item, words }) => item === id && words === title!.words)) {
        places.set(id, place);
        break;
      }
    }
  }
  const placeless = owns.flatMap((own): [string, readonly PlacedLine[]][] =>
    places.has(own[0]!.item!) ? [] : [[own[0]!.item!, own]],
  );
  return { places, placeless: new Map(placeless) };
}

/** The items that the compile leaves out, with the compile that takes them all. */
export interface AllTaken {
  compiles: FileCompiles;
  /** Where each goes that has no place in the Draft folder. */
  places: ReadonlyMap<string, ItemPlace>;
  /** The lines of each item that is still in no compile, as the compile would write them. */
  placeless: ReadonlyMap<string, readonly PlacedLine[]>;
}

/** The compile of the project with each item that it leaves out and that a file can hold. */
export async function allTaken(
  reading: Reading,
  written: readonly CompiledFile[],
  leftOut: ReadonlyMap<string, readonly LeftOutItem[]>,
  texts: ReadonlyMap<string, string>,
): Promise<AllTaken> {
  const { compiling, field } = reading;
  const ids = new Set([...leftOut.values()].flatMap((items) => items.map(({ id }) => id)));
  const first = new FileCompiles(await withLeftOut(compiling, ids, new Map()), field);
  const places = new Map<string, ItemPlace>();
  const placeless = new Map<string, readonly PlacedLine[]>();
  const taken = new Set(written.flatMap(({ items }) => items.map(({ id }) => id)));
  for (const [name, items] of leftOut) {
    const marked = await first.marked(name);
    const lines = placedLines(marked);
    const has = new Set(lines.map(({ item }) => item));
    const without = items.filter(({ id }) => !has.has(id)).map(({ id }) => id);
    if (without.length > 0) {
      const held = new Set(items.map(({ id }) => id));
      const both = { was: lines, now: linesIn(texts.get(name)!) };
      const by = { ids: without, held, taken: new Set([...taken, ...ids]) };
      const found = await foundPlaces(reading, name, both, by);
      found.places.forEach((place, id) => places.set(id, place));
      found.placeless.forEach((own, id) => placeless.set(id, own));
    }
  }
  return places.size === 0
    ? { compiles: first, places, placeless }
    : {
        compiles: new FileCompiles(await withLeftOut(compiling, ids, places), field),
        places,
        placeless,
      };
}
