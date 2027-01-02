/**
 * The files that the project compiles, in a second ingest: what changed in each, and what the ingest
 * leaves as it is, in words. A file that did not change gives nothing. The uncompile brings the
 * changes back to the items, but for front matter that is the whole text of an item.
 */
import * as path from 'pathe';
import { comparedFiles } from '../compile/compared-files.ts';
import { BLANK_LINE } from '../compile/section-layout.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { CompiledFile } from '../compile/compile-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { EditingModel } from '../edit/editable.ts';
import { isThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import { isOutside } from '../project/files.ts';
import { writingOf } from './compile-writing.ts';
import { folderReading } from './classify-folder.ts';
import { naming } from './file-naming.ts';
import { placeholdersIn } from './filled-text.ts';
import { htmlEnds } from './html-ends.ts';
import { headingsInside } from './headings-inside.ts';
import { emptyLinesLeft, linesAfterEmpty } from './held-lines.ts';
import { frontHolder, withFront } from './front-holder.ts';
import { frontOf, heldChange } from './held-changes.ts';
import type { HeldChange } from './held-changes.ts';
import type { HeldReading } from './block-words.ts';
import { withPartedBreaks } from '../compile/file-sections.ts';
import { withSectionsApart } from '../compile/section-breaks.ts';
import { FileCompiles } from './file-compiles.ts';
import { standingFiles } from './standing-files.ts';
import type { StandingFile } from './standing-files.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { lostLooks } from './lost-looks.ts';
import { readMarkdown } from './markdown-files.ts';
import type { Block } from './markdown-tree.ts';
import type { IngestSettings } from './ingest-settings.ts';
import { noLines, rawParagraphs } from './raw-lines.ts';
import type { StyleRoles } from './style-mapping.ts';
import { wrapWords } from './taken-wraps.ts';
import { quotedItem, leftOutLine, emptyWords, quoteWords, staysOut, quoted } from './held-words.ts';

/** Where a second ingest reads the files that the project compiles. */
export interface HeldPlace {
  reads: FileReads;
  /** The folder that the paths of the files start from. */
  root: string;
  /** The custom field that holds each path. */
  field: string;
  /** The files that come in again, by their full paths. */
  files: ReadonlySet<string>;
  /** The folder that comes in whole, if one does, so that a file that is not there is gone. */
  whole: string | undefined;
}

/** What changed in the files that the project compiles. */
export interface HeldFiles {
  /**
   * The model that compiles the files, with the items that the project's compile leaves out and whose
   * text the files hold.
   */
  model: ScrivenerModel;
  /** Each file that changed, by its full path, with its changes in the compile's own form. */
  changed: Map<string, string>;
  /** Every file as `model` compiles it, by its full path, with its sections apart. */
  compiled: Map<string, string>;
  /** The same files with their marks. */
  marked: Map<string, BoundText>;
  /** The item that holds each changed file's front matter alone, by the file's full path. */
  frontItems: Map<string, string>;
  /** The full path of each changed file whose front matter is in an item with more of its text. */
  frontsInPage: Set<string>;
  /** The new text of each item that is a file's front matter, with the file's path. */
  fronts: { item: string; blocks: Block[]; file: string }[];
  /** Each change to a file that stays out, in words, with its file's path. */
  left: string[];
  /** The files that `left` says something of, by their paths from the folder. */
  leftIn: Set<string>;
  /**
   * What stands between the folder and the project with no change to a file, in words: text of an
   * item that the compile leaves out, a file that is not there, and what `headingsInside` says.
   */
  standing: string[];
  /** Each file whose wrapped lines join as they come in, and each that lacks text of the format, in words. */
  writtenOtherwise: string[];
  /** The lines after the empty lines that `writtenOtherwise` counts, from 1, by the file's path. */
  saidLines: Map<string, number[]>;
  /** What a read of a file again goes by, as `changedAgain` reads it. */
  reading: HeldReading;
  /** The text of each file that the project compiles and that came in, by its full path. */
  read: Map<string, string>;
  /** The text of each changed file, by its full path. */
  texts: Map<string, string>;
  /** The text of each file whose changes stay out, by its full path. */
  leftTexts: Map<string, string>;
  /**
   * Each changed file that holds placeholders, by its full path, as the compile writes it with each
   * placeholder as written, as the file has them.
   */
  asWritten: Map<string, string>;
  /** Each title that the compile writes in a changed file, by its item's ID. */
  titles: Map<string, string>;
}

/**
 * What changed in a file beside its compile. A first look compares the two alone. Where they
 * differ, the look goes by the compile's marks, and by its placeholders where the file has one.
 */
export async function changeOf(
  held: HeldReading,
  compiles: FileCompiles,
  { name, text: compiled }: CompiledFile,
  text: string,
): Promise<HeldChange> {
  const marked = await compiles.marked(name);
  const change = naming(name, () =>
    heldChange(held, name, compiled, text, undefined, undefined, undefined, marked),
  );
  const isChanged =
    change.text !== compiled ||
    change.front !== undefined ||
    change.joined !== undefined ||
    change.newNotes !== undefined;
  if (!isChanged) {
    return change;
  }
  const [isLayouts, ends] = [layoutsOwn(marked), htmlEnds(marked)];
  const asWritten = placeholdersIn(text).length > 0 ? await compiles.asWritten(name) : undefined;
  return heldChange(held, name, compiled, text, isLayouts, asWritten, ends, marked);
}

/**
 * The changed files that a model, which holds their changes, still compiles otherwise than they
 * say. A second ingest of such a file would find a change again.
 *
 * @param compiling - The model, with the changes in it.
 * @param field - The custom field that holds each path.
 * @param root - The folder that the paths of the files start from.
 * @param held - What the first read of the files found.
 * @returns The full path of each such file, and the model's compile of each file, by its full path.
 */
export async function changedAgain(
  compiling: ScrivenerModel,
  field: string,
  root: string,
  { reading, texts, frontsInPage }: Pick<HeldFiles, 'reading' | 'texts' | 'frontsInPage'>,
): Promise<{ again: Set<string>; marked: Map<string, BoundText> }> {
  const { files } = await comparedFiles(compiling, field);
  const compiles = new FileCompiles(compiling, field);
  const again = new Set<string>();
  for (const [full, text] of texts) {
    // The change set moves no item, so the model still compiles each changed file.
    const file = files.find(({ name }) => path.join(root, name) === full)!;
    const found = await changeOf(reading, compiles, file, text);
    const change = frontsInPage.has(full) ? withFront(found, file.text) : found;
    // A footnote that the compile lacks is a change too, which the text leaves out.
    if (change.text !== file.text || change.joined !== undefined || change.newNotes !== undefined) {
      again.add(full);
    }
  }
  const marked = new Map<string, BoundText>();
  for (const { name } of files) {
    marked.set(path.join(root, name), await compiles.marked(name));
  }
  return { again, marked };
}

/** Whether a part of a compiled file holds none of an item's title, text, synopsis or notes. */
function layoutsOwn({ marks }: BoundText): (place: BlockPlace) => boolean {
  const items = marks.filter(
    (mark) =>
      mark.kind === 'source' ||
      mark.kind === 'field' ||
      mark.kind === 'note' ||
      (mark.kind === 'heading' && mark.part === 'title'),
  );
  return ({ start, end }) => !items.some((mark) => mark.start < end && start < mark.end);
}

/** What the result says of a file that the folder does not hold, by the setting. */
const DELETED_FILE = {
  keep: (name: string, items: string) =>
    `${name}: the folder does not hold this file. Its items stay as they are: ${items}.`,
} satisfies Record<IngestSettings['deletedFile'], unknown>;

/**
 * Holds a file that changed: its changes in the compile's own form, its text, its compile with the
 * placeholders as written where it holds any, and each title that its compile writes.
 */
async function holdChanged(
  result: HeldFiles,
  compiles: FileCompiles,
  { name, full }: { name: string; full: string },
  { now, text, asWritten }: { now: string; text: string; asWritten: string | undefined },
): Promise<void> {
  result.changed.set(full, now);
  result.texts.set(full, text);
  if (asWritten !== undefined) {
    result.asWritten.set(full, asWritten);
  }
  const marked = await compiles.marked(name);
  for (const mark of marked.marks) {
    if (mark.kind === 'heading' && mark.part === 'title') {
      result.titles.set(mark.heading, marked.text.slice(mark.start, mark.end));
    }
  }
}

/** Takes a file's changed front matter in, or says why it stays out. `holder` is the item that is it. */
function holdFront(
  { fronts, left, reading: held }: HeldFiles,
  name: string,
  front: string | undefined,
  holder: string | undefined,
): void {
  if (front === undefined) {
    return;
  }
  const { rawStyle } = held.reading;
  const item = front === '' ? undefined : holder;
  if (item === undefined || rawStyle === undefined) {
    left.push(
      `${name}: its front matter changed, and no item of the file holds the front matter alone. So the project keeps what it had.`,
    );
    return;
  }
  const blocks = rawParagraphs(front, rawStyle, held.writing);
  if (blocks === undefined) {
    left.push(`${name}: its front matter changed. ${noLines(rawStyle)}`);
  } else {
    fronts.push({ item, blocks, file: name });
  }
}

/** The text of each file, by its path from the folder. */
async function textsAt({
  reads,
  root,
  files,
}: Pick<HeldPlace, 'reads' | 'root' | 'files'>): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const full of files) {
    texts.set(path.relative(root, full), await readMarkdown(reads, full));
  }
  return texts;
}

/** The text that a changed file reads as. One that holds more than the project takes reads without the rest. */
const textHeld = (
  { text, leftOut, left }: StandingFile,
  marked: BoundText,
  whole: string,
): string => (leftOut.length + left.length === 0 ? withPartedBreaks(marked, whole) : text);

/** Says what of a file stays out, or comes in beside what stays out, by the place of its items. */
function sayStanding(
  result: HeldFiles,
  name: string,
  { leftOut, left, standing }: StandingFile,
): void {
  result.left.push(...left);
  result.standing.push(...standing);
  for (const each of leftOut) {
    // A part with other words, or fewer, is a change to the file, which stays out.
    const isChange = each.other.length > 0 || each.gone.length > 0;
    (isChange ? result.left : result.standing).push(leftOutLine(name, each));
  }
}

/** What the files hold before any of them is read. */
const nothingHeld = (reading: HeldReading, model: ScrivenerModel): HeldFiles => ({
  model,
  changed: new Map(),
  compiled: new Map(),
  marked: new Map(),
  frontItems: new Map(),
  frontsInPage: new Set(),
  fronts: [],
  left: [],
  leftIn: new Set(),
  standing: [],
  writtenOtherwise: [],
  saidLines: new Map(),
  reading,
  read: new Map(),
  texts: new Map(),
  leftTexts: new Map(),
  asWritten: new Map(),
  titles: new Map(),
});

/**
 * What changed in the files that the project compiles, since it last compiled to them or took them
 * in.
 *
 * @param model - The project to take the changes into.
 * @param source - The classification, and the model that compiles the project.
 * @param place - Where the files are.
 * @param roles - The style that each kind of Markdown means in the project.
 * @param settings - The settings of the ingest.
 * @throws Error What stops the read of a file, with the file's path.
 */
export async function heldFiles(
  model: EditingModel,
  { classification, model: compiling }: ClassifiedSource,
  { reads, root, field, files, whole }: HeldPlace,
  roles: StyleRoles,
  settings: IngestSettings,
): Promise<HeldFiles> {
  const { reading } = await folderReading(compiling, roles);
  const held = { reading, writing: await writingOf(compiling) };
  const read = await textsAt({ reads, root, files });
  const standing = await standingFiles(model, withSectionsApart(compiling), field, held, read);
  const { compiles, written } = standing;
  const ignored = new Set(classification.ignored);
  const result = nothingHeld(held, standing.model);
  for (const file of written) {
    const { name, text: compiled, items } = file;
    const full = path.join(root, name);
    result.compiled.set(full, compiled);
    const marked = await compiles.marked(name);
    result.marked.set(full, marked);
    const text = read.get(name);
    if (text === undefined) {
      const isIn = whole !== undefined && !isOutside(whole, full);
      if (isIn && !ignored.has(name) && !(await isThere(reads, full))) {
        const named = items.map(quotedItem).join(', ');
        result.standing.push(DELETED_FILE[settings.deletedFile](name, named));
      }
      continue;
    }
    const saidBefore = result.left.length;
    result.read.set(full, text);
    const stands = standing.files.get(name)!;
    const { wraps } = stands;
    const found = await changeOf(held, compiles, file, stands.text);
    const isChanged = found.text !== compiled || found.front !== undefined;
    const asWritten = await (isChanged && placeholdersIn(text).length > 0
      ? compiles.asWritten(name)
      : undefined);
    const own = [asWritten ?? compiled, compiled].map(frontOf);
    const holder = await (isChanged && own[0] !== '' ? frontHolder(model, file, own) : undefined);
    const change = holder?.isAlone === false ? withFront(found, compiled) : found;
    const empty = naming(name, () => emptyLinesLeft(held, name, change.text, stands.text));
    result.writtenOtherwise.push(
      ...[...wrapWords(wraps.lines), ...emptyWords(empty), ...quoteWords(change)].map(
        (each) => `${name}: ${each}`,
      ),
    );
    result.writtenOtherwise.push(...stands.rewritten);
    result.standing.push(...(await headingsInside(classification, name, text, compiles)));
    result.saidLines.set(name, linesAfterEmpty(held, name, text, empty));
    if (change.text !== compiled) {
      const texts = { now: change.text, text: textHeld(stands, marked, text), asWritten };
      await holdChanged(result, compiles, { name, full }, texts);
      if (holder?.isAlone) {
        result.frontItems.set(full, holder.item);
      } else if (holder) {
        result.frontsInPage.add(full);
      }
    }
    sayStanding(result, name, stands);
    if (change.newNotes !== undefined || change.joined !== undefined) {
      result.leftTexts.set(full, text);
    } else if (stands.out.length > 0) {
      result.leftTexts.set(full, [stands.text.trimEnd(), ...stands.out].join(BLANK_LINE));
    }
    result.left.push(...staysOut(name, found));
    for (const { look, words } of await lostLooks(model, held, { name, text, compiled }, items)) {
      result.left.push(
        `${name}: the project does not take the ${look} of these words, since the compile format writes no ${look} text: ${quoted(words)}.`,
      );
    }
    holdFront(result, name, change.front, holder?.item);
    if (result.left.length > saidBefore) {
      result.leftIn.add(name);
    }
  }
  return result;
}
