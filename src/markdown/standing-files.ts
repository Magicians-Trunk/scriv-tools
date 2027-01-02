/**
 * The files that come in again, each beside the compile that holds what the file holds. A file can
 * have the text of an item that the compile leaves out now. So its compile here takes that item too,
 * and each line of the file goes by the place of its item in that compile.
 */
import { changedMarks } from '../compile/changed-marks.ts';
import { alignedFile, withPartedBreaks } from '../compile/file-sections.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import type { LineStep } from '../compile/aligned-lines.ts';
import { comparedFiles } from '../compile/compared-files.ts';
import type { CompiledFile } from '../compile/compile-files.ts';
import { goneMarks, withLayoutEnds } from '../compile/gone-marks.ts';
import { withLineBreaks } from '../compile/section-breaks.ts';
import { unsureLosses } from '../compile/unsure-places.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { HeldReading } from './block-words.ts';
import { FileCompiles } from './file-compiles.ts';
import { naming } from './file-naming.ts';
import { textsOf } from './front-holder.ts';
import {
  besideLine,
  goneMarkLine,
  inPlaceLine,
  lossLine,
  markLine,
  quotedItem,
} from './held-words.ts';
import { withLeftOut } from './left-out-model.ts';
import { allTaken } from './left-out-compile.ts';
import type { AllTaken, Reading } from './left-out-compile.ts';
import { leftOutPart } from './left-out-parts.ts';
import type { LeftOutItem, LeftOutPart } from './left-out-parts.ts';
import { withLosses, withMarks, withoutLines, withOutSections } from './out-sections.ts';
import { wrapsTaken } from './taken-wraps.ts';
import type { TakenWraps } from './taken-wraps.ts';
import { trashedLines } from './trashed-lines.ts';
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
  /** The lines of those changes, which the text lacks. */
  out: string[];
  /** The text of the format that the file has no more, and that the compile writes again, in words. */
  rewritten: string[];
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

/** What a file holds of the items that the compile leaves out, by the compile that takes them all. */
interface HeldLines extends Omit<StandingFile, 'leftOut' | 'rewritten'> {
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
  const without = items.flatMap(({ id }) => {
    const own = placeless.get(id);
    return own === undefined ? [] : [own];
  });
  const { out, near, own, titles: written } = unsureLines(aligned, titles, without);
  const blocks = trashedLines(held, name, wraps.spaced, aligned, items, placeless);
  for (const [line, block] of blocks) {
    if (!out.has(line) && !own.has(line)) {
      own.set(line, block.held.item.id);
      near.delete(line);
    }
  }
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
    out: wordsAt([...out.keys()]),
    standing: asks(near, inPlaceLine),
    changed: items.flatMap((item) => {
      const lines = [...own].flatMap(([line, id]) => (id === item.id ? [line] : []));
      const words = [
        ...wordsAt(lines.filter((line) => !blocks.has(line))),
        ...new Set(lines.flatMap((line) => blocks.get(line) ?? [])),
      ].flatMap((each) => (typeof each === 'string' ? [each] : each.paragraphs));
      if (lines.length === 0) {
        return [];
      }
      const part = leftOutPart(item, item.texts, words);
      const isThere = (text: string) =>
        item.inTrash && aligned.now.some((line) => withoutHashes(line.words) === text);
      return [{ ...part, gone: part.gone.filter((text) => !isThere(text)) }];
    }),
    has: items.flatMap(({ id }) => (there.has(id) ? [id] : [])),
  };
}

/** What the file holds of each item, in the place of the item and at other places. */
function withOthers(parts: readonly LeftOutPart[], others: readonly LeftOutPart[]): LeftOutPart[] {
  const placed = parts.map((part) => {
    const other = others.filter(({ item }) => item.id === part.item.id);
    return { ...part, other: [...part.other, ...other.flatMap((each) => each.other)] };
  });
  const isPlaced = ({ item }: LeftOutPart) => parts.some((part) => part.item.id === item.id);
  return [...placed, ...others.filter((part) => !isPlaced(part))];
}

/** The file as it stands beside a compile that leaves out no item whose text it has. */
function standingAlone(
  held: HeldReading,
  name: string,
  raw: string,
  compiled: string,
): StandingFile {
  const wraps = naming(name, () => wrapsTaken(held, name, raw, compiled));
  return { text: wraps.spaced, wraps, leftOut: [], left: [], out: [], rewritten: [], standing: [] };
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

/** The file with the lines of the format as the compile has them, where it has others that can be those. */
function withoutChangedMarks(
  name: string,
  file: StandingFile,
  marked: BoundText,
  named: (id: string) => string,
): StandingFile {
  const found = changedMarks(marked, file.text, alignedFile(marked, file.text));
  if (found.length === 0) {
    return file;
  }
  return {
    ...file,
    text: withMarks(file.text, marked.text, found),
    left: [...file.left, ...found.map((mark) => markLine(name, mark, mark.items.map(named)))],
    out: [...file.out, ...found.flatMap(({ lines }) => lines.map(({ words }) => words))],
  };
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
  const named = namesOf(model);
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
    const whole = { ...rest, text: parted(marked, rest.text), leftOut: [], rewritten: [] };
    // A line of the format can move from such an item to another one.
    const kept = withoutChangedMarks(name, whole, marked, named);
    const { text, leftOut: parts } =
      items.length === 0
        ? kept
        : withOutSections(held, name, compiled, kept.text, alignedFile(marked, kept.text), items);
    files.set(name, { ...kept, text, leftOut: withOthers(parts, others) });
  }
  for (const [name, file] of files) {
    const marked = await result.compiles.marked(name);
    const marksKept = withoutChangedMarks(name, file, marked, named);
    const ended = withLayoutEnds(marked, marksKept.text, alignedFile(marked, marksKept.text));
    const settled = withoutUnsureLosses(name, { ...marksKept, text: ended.text }, marked, named);
    const gone = [...ended.gone, ...goneMarks(marked, alignedFile(marked, settled.text))];
    const rewritten = gone.map((mark) => goneMarkLine(name, mark, mark.items.map(named)));
    files.set(name, { ...settled, rewritten });
  }
  return { ...result, files };
}
