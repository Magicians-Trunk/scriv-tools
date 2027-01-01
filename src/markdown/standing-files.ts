/**
 * The files that come in again, each beside the compile that holds what the file holds. A file can
 * have the text of an item that the compile leaves out now. So its compile here takes that item too,
 * and each line of the file goes by the place of its item in that compile.
 */
import { alignedFile, isBetween, withPartedBreaks } from '../compile/file-sections.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import { alignedLines } from '../compile/aligned-lines.ts';
import type { LineStep } from '../compile/aligned-lines.ts';
import { comparedFiles } from '../compile/compared-files.ts';
import type { CompiledFile } from '../compile/compile-files.ts';
import { linesIn, placedLines } from '../compile/placed-lines.ts';
import type { FileLine, PlacedLine } from '../compile/placed-lines.ts';
import { withLineBreaks } from '../compile/section-breaks.ts';
import { unsureLosses } from '../compile/unsure-places.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { draftFolder, findItem, flatten, indexBinder } from '../project/project.ts';
import type { BinderIndex } from '../project/project.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { HeldReading } from './block-words.ts';
import { FileCompiles } from './file-compiles.ts';
import { naming } from './file-naming.ts';
import { textsOf } from './front-holder.ts';
import { besideLine, inPlaceLine, lossLine, quotedItem } from './held-words.ts';
import { withLeftOut } from './left-out-model.ts';
import type { ItemPlace } from './left-out-model.ts';
import { leftOutPart } from './left-out-parts.ts';
import type { LeftOutItem, LeftOutPart } from './left-out-parts.ts';
import { withLosses, withoutLines, withOutSections } from './out-sections.ts';
import { wrapsTaken } from './taken-wraps.ts';
import type { TakenWraps } from './taken-wraps.ts';
import { unsureLines, withoutHashes } from './unsure-lines.ts';

/** A file that comes in again, beside its compile. */
export interface StandingFile {
  /** The file without its soft wraps, and without what stays out by its place. */
  text: string;
  wraps: TakenWraps;
  /** The items that the project's compile leaves out, whose text the file holds still. */
  leftOut: LeftOutPart[];
  /** Each change that stays out, since nothing tells which item it is of, in words. */
  left: string[];
  /** What to know of a change that comes in beside the place of an item that is left out, in words. */
  standing: string[];
}

/** The files that come in again, and the compile to read them by. */
export interface StandingFiles {
  /** The model that compiles the items whose text the files hold. */
  model: ScrivenerModel;
  compiles: FileCompiles;
  written: CompiledFile[];
  files: Map<string, StandingFile>;
}

/** The items that keep each path and that the compile leaves out, by the path. */
async function leftOutItems(
  model: EditingModel,
  field: string,
  written: readonly CompiledFile[],
  names: ReadonlySet<string>,
): Promise<Map<string, LeftOutItem[]>> {
  const { binder } = model.project;
  const compiled = new Set(written.flatMap(({ items }) => items.map(({ id }) => id)));
  const trash = flatten(binder.filter(({ type }) => type === 'TrashFolder'));
  const trashed = new Set(trash.map(({ id }) => id));
  const leftOut = new Map<string, LeftOutItem[]>();
  for (const { id, title, metadata } of flatten(binder)) {
    const file = metadata?.custom[field];
    if (file !== undefined && names.has(file) && !compiled.has(id)) {
      const item = { id, title, texts: await textsOf(model, id), inTrash: trashed.has(id) };
      leftOut.set(file, [...(leftOut.get(file) ?? []), item]);
    }
  }
  return leftOut;
}

/** What the read of the files goes by. */
interface Reading {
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

/** A number of an item, such as `2.1`, which goes by its place. */
const NUMBER = /\d+(?:\.\d+)*/g;

/** What a layout writes before a title, with no heading level and with each number the same. */
const withoutPlace = (before: string) => withoutHashes(before).replace(NUMBER, '0');

/** An item's lines, with its title as the file has it, at any heading level and with any number. */
function atLevelOf(now: readonly FileLine[], own: readonly PlacedLine[]): PlacedLine[] {
  return own.map((line) => {
    const title = line.words.slice(line.before.length);
    const before = withoutPlace(line.before);
    const has =
      line.isTitle &&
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
  /** The first line of each other one that writes something. */
  placeless: Map<string, PlacedLine>;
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
  const placeless = owns.flatMap(([first]): [string, PlacedLine][] =>
    places.has(first!.item!) ? [] : [[first!.item!, first!]],
  );
  return { places, placeless: new Map(placeless) };
}

/** The items that the compile leaves out, with the compile that takes them all. */
interface AllTaken {
  compiles: FileCompiles;
  /** Where each goes that has no place in the Draft folder. */
  places: ReadonlyMap<string, ItemPlace>;
  /** The first line of each item that is still in no compile, as the compile would write it. */
  placeless: ReadonlyMap<string, PlacedLine>;
}

/** The compile of the project with each item that it leaves out and that a file can hold. */
async function allTaken(
  reading: Reading,
  written: readonly CompiledFile[],
  leftOut: ReadonlyMap<string, readonly LeftOutItem[]>,
  texts: ReadonlyMap<string, string>,
): Promise<AllTaken> {
  const { compiling, field } = reading;
  const ids = new Set([...leftOut.values()].flatMap((items) => items.map(({ id }) => id)));
  const first = new FileCompiles(await withLeftOut(compiling, ids, new Map()), field);
  const places = new Map<string, ItemPlace>();
  const placeless = new Map<string, PlacedLine>();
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
      found.placeless.forEach((line, id) => placeless.set(id, line));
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

/** What a file holds of the items that the compile leaves out, by the compile that takes them all. */
interface HeldLines extends Omit<StandingFile, 'leftOut'> {
  /** The items whose words it has, where nothing of the item is as the compile writes it. */
  changed: LeftOutPart[];
  /** The items whose text it has, by their binder IDs. */
  has: string[];
}

/** Each set of items, with the lines that can be of any of them, in order. */
function byItems(lines: ReadonlyMap<number, ReadonlySet<string>>) {
  const groups = new Map<string, { ids: readonly string[]; at: number[] }>();
  for (const [line, ids] of [...lines].toSorted(([a], [b]) => a - b)) {
    const key = [...ids].join(' ');
    const group = groups.get(key) ?? { ids: [...ids], at: [] };
    group.at.push(line);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Gives each item of a project in words, by its binder ID. */
function namesOf({ project }: EditingModel): (id: string) => string {
  const items = new Map(flatten(project.binder).map((item) => [item.id, item]));
  return (id) => quotedItem(items.get(id)!);
}

/** The item that compiles whose text stands right above a line of the file, or right below it where none does. */
function itemBeside(
  aligned: AlignedFile,
  line: number,
  leftOut: ReadonlyMap<string, string | undefined>,
): string | undefined {
  const { was, steps } = aligned;
  const at = steps.findIndex((step) => 'now' in step && step.now === line);
  const itemAt = (step: LineStep) => {
    const item = step.kind === 'came' || step.kind === 'absent' ? undefined : was[step.was]!.item;
    return item === undefined || leftOut.has(item) ? undefined : item;
  };
  return (
    itemAt(steps[at]!) ??
    steps
      .slice(0, at)
      .map(itemAt)
      .findLast((item) => item !== undefined) ??
    steps
      .slice(at)
      .map(itemAt)
      .find((item) => item !== undefined)
  );
}

/** Reads which items a file holds, and takes out the lines that can be of one or of the other. */
function heldLines(
  { model, held }: Reading,
  name: string,
  raw: string,
  marked: BoundText,
  items: readonly LeftOutItem[],
  placeless: AllTaken['placeless'],
): HeldLines {
  const wraps = naming(name, () => wrapsTaken(held, name, raw, marked.text));
  const titles = new Map(items.map(({ id, title }) => [id, title]));
  const aligned = alignedFile(marked, wraps.spaced, new Set(titles.keys()));
  const without = items.flatMap(({ id }) => placeless.get(id) ?? []);
  const { out, near, own, titles: written } = unsureLines(aligned, titles, without);
  const named = namesOf(model);
  const wordsAt = (lines: readonly number[]) => lines.map((line) => aligned.now[line]!.words);
  const asks = (lines: ReadonlyMap<number, ReadonlySet<string>>, say: typeof besideLine) =>
    byItems(lines).map(({ ids: others, at }) => {
      const beside = itemBeside(aligned, at[0]!, titles);
      const leftOut = items.filter(({ id }) => others.includes(id));
      return say(name, wordsAt(at), beside === undefined ? 'another item' : named(beside), leftOut);
    });
  const there = new Set(
    aligned.steps.flatMap((step) =>
      step.kind === 'same' || step.kind === 'changed' ? [aligned.was[step.was]!.item] : [],
    ),
  );
  return {
    text: withoutLines(wraps.spaced, aligned, new Set([...out.keys(), ...own.keys(), ...written])),
    wraps,
    left: asks(out, besideLine),
    standing: asks(near, inPlaceLine),
    changed: items.flatMap((item) => {
      const lines = [...own].flatMap(([line, id]) => (id === item.id ? [line] : []));
      return lines.length === 0 ? [] : [leftOutPart(item, item.texts, wordsAt(lines))];
    }),
    has: items.flatMap(({ id }) => (there.has(id) ? [id] : [])),
  };
}

/** The file as it stands beside a compile that leaves out no item whose text it has. */
function standingAlone(
  held: HeldReading,
  name: string,
  raw: string,
  compiled: string,
): StandingFile {
  const wraps = naming(name, () => wrapsTaken(held, name, raw, compiled));
  return { text: wraps.spaced, wraps, leftOut: [], left: [], standing: [] };
}

/** The file with the lines again that went from it, where nothing tells which item lost them. */
function withoutUnsureLosses(
  name: string,
  file: StandingFile,
  marked: BoundText,
  named: (id: string) => string,
): StandingFile {
  const aligned = alignedFile(marked, file.text);
  const losses = unsureLosses(aligned);
  if (losses.length === 0) {
    return file;
  }
  const said = losses.map(({ from, to, items }) => {
    const gone = aligned.was.slice(from, to + 1).filter(({ isBreak }) => !isBreak);
    return lossLine(
      name,
      gone.map(({ words }) => words),
      items.map(named),
    );
  });
  const text = withLosses(file.text, marked.text, aligned, losses);
  return { ...file, text, left: [...file.left, ...said] };
}

/**
 * Reads the files that come in again beside the compile that holds what they hold.
 *
 * @param model - The project to take the changes into.
 * @param compiling - The model that compiles the project. With its sections apart, so are those of the files.
 * @param field - The custom field that holds each path.
 * @param held - What the comparison reads.
 * @param texts - The files, by their paths from the folder.
 */
export async function standingFiles(
  model: EditingModel,
  compiling: ScrivenerModel,
  field: string,
  held: HeldReading,
  texts: ReadonlyMap<string, string>,
): Promise<StandingFiles> {
  const { files: written } = await comparedFiles(compiling, field);
  const own = new FileCompiles(compiling, field);
  const changed = new Set<string>();
  for (const { name } of written) {
    const text = texts.get(name);
    if (text !== undefined && text !== withLineBreaks(await own.marked(name))) {
      changed.add(name);
    }
  }
  const leftOut = await leftOutItems(model, field, written, changed);
  const parted = (marked: BoundText, text: string) =>
    compiling.format.sectionsApart ? withPartedBreaks(marked, text) : text;
  const files = new Map<string, StandingFile>();
  const lines = new Map<string, HeldLines>();
  let result = { model: compiling, compiles: own, written };
  if (leftOut.size > 0) {
    const reading = { model, compiling, field, held };
    const { compiles, places, placeless } = await allTaken(reading, written, leftOut, texts);
    for (const [name, items] of leftOut) {
      const marked = await compiles.marked(name);
      lines.set(name, heldLines(reading, name, texts.get(name)!, marked, items, placeless));
    }
    const has = new Set([...lines.values()].flatMap((each) => each.has));
    if (has.size > 0) {
      const at = new Map([...places].filter(([id]) => has.has(id)));
      const taking = await withLeftOut(compiling, has, at);
      result = {
        model: taking,
        compiles: new FileCompiles(taking, field),
        written: (await comparedFiles(taking, field)).files,
      };
    }
  }
  for (const { name, text: compiled } of result.written) {
    const raw = texts.get(name);
    if (raw === undefined) {
      continue;
    }
    const marked = await result.compiles.marked(name);
    const found = lines.get(name);
    if (found === undefined) {
      const isSame = raw === withLineBreaks(marked);
      const alone = standingAlone(held, name, raw, isSame ? raw : compiled);
      files.set(name, {
        ...alone,
        text: isSame ? compiled : parted(marked, alone.text),
      });
      continue;
    }
    const { changed: others, has, ...rest } = found;
    const items = leftOut.get(name)!.filter(({ id }) => has.includes(id));
    const apart = parted(marked, rest.text);
    const { text, leftOut: parts } =
      items.length === 0
        ? { text: apart, leftOut: [] }
        : withOutSections(held, name, compiled, apart, alignedFile(marked, apart), items);
    files.set(name, { ...rest, text, leftOut: [...parts, ...others] });
  }
  const named = namesOf(model);
  for (const [name, file] of files) {
    files.set(name, withoutUnsureLosses(name, file, await result.compiles.marked(name), named));
  }
  return { ...result, files };
}
