/**
 * The files that a project compiles, right before a second ingest takes their changes in. Where the
 * project changed since a file last came in or went out, the file reads with the project's text in that
 * place, so the ingest finds no change there. Where both changed the same text, a person says which
 * one the page takes.
 */
import * as path from 'pathe';
import { comparedFiles } from '../compile/compared-files.ts';
import type { CompiledFile } from '../compile/compile-files.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { folderReading } from '../markdown/classify-folder.ts';
import { naming } from '../markdown/file-naming.ts';
import { writingOf } from '../markdown/compile-writing.ts';
import { frontOf } from '../markdown/held-changes.ts';
import { changeOf, FileCompiles, leftOutItems } from '../markdown/held-files.ts';
import { linkPlan } from '../markdown/kept-links.ts';
import { readMarkdown } from '../markdown/markdown-files.ts';
import { withHeldLinks } from '../markdown/moved-links.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import { wrapsTaken } from '../markdown/taken-wraps.ts';
import { textBytes, whyNotUtf8 } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { comparedSides } from './compared-sides.ts';
import type { SidesStep } from './compared-sides.ts';
import type { PicksSide, SideAnswers, SideQuestion } from './side-questions.ts';
import { causeOf, frontStep, itemsAt, pageItems, SidesAsker, takenPage } from './sides-asker.ts';
import type { CausedStep, ComparedPage, PageSteps } from './sides-asker.ts';
import { sharedParts } from './text-parts.ts';
import { isUnsure } from './text-records.ts';
import type { TextRecord, TextRecords } from './text-records.ts';

/** The files to settle, and what says which side of each changed. */
export interface SidesSource {
  /** The project now, in the order of its compile. */
  model: ScrivenerModel;
  /** The files in memory that hold the folder. A file that takes text of the project changes there. */
  files: Pick<MemoryFiles, 'promises' | 'takeIn'>;
  /** The folder that the paths of the files start from. */
  root: string;
  /** The custom field that holds each path. */
  field: string;
  /** The files that come in and that the project compiles, by their paths from the folder. */
  names: ReadonlySet<string>;
  /** The style that each kind of Markdown means in the project. */
  roles: StyleRoles;
  /** The files as they last came in or went out. */
  last: TextRecords;
  /** The files that moved since, whose record has the path from before. */
  moved?: readonly FileMove[];
  /** The answers that the person gave already. */
  answers?: SideAnswers;
  /** Asks the person of a place with no answer. */
  picksSide?: PicksSide | undefined;
}

/** What the settle of a folder's files came to. */
export interface SettledSides {
  /**
   * Each place where both sides changed, or where no record tells which one did, with the side that the
   * person chose. The project's text stays at a place with none.
   */
  questions: SideQuestion[];
  /** The text of each file that takes text of the project, by its path from the folder. */
  texts: Map<string, string>;
  /** The bytes that each file of `texts` had, for a check that the disk still has them. */
  asRead: Map<string, Uint8Array>;
  /** The files that lack a change that the project alone made, by their paths from the folder. */
  behind: string[];
  /** Each item that takes a change of a file, and that something wrote since the record of the file. */
  written: WrittenItem[];
}

/** An item that takes a change of a file, and that something wrote since the file last came in or went out. */
export interface WrittenItem extends Pick<SideQuestion, 'file' | 'item'> {}

/** A settle with nothing to compare. */
export const nothingSettled = (): SettledSides => ({
  questions: [],
  texts: new Map(),
  asRead: new Map(),
  behind: [],
  written: [],
});

/**
 * The stretches of a page, where one that a side alone changed asks too if the record can't prove it.
 * That is so for an item that changed with its file and with no word to the record. It is so for an item
 * that something wrote since, and that has no other text than the record: a text of before can be back in
 * it.
 */
function provenSteps(page: ComparedPage, asker: SidesAsker): PageSteps {
  const { record, versions, was } = page;
  const steps = comparedSides(versions.project, versions.file, was);
  const changed = new Set(
    steps
      .filter(({ isAlike, takes }) => !isAlike && takes !== 'file')
      .map(({ project }) => ({ project, items: itemsAt(page, project) }))
      // Text that is gone between two items can be of either, so it says nothing of one.
      .filter(({ project, items }) => project.start < project.end || items.length === 1)
      .flatMap(({ items }) => items),
  );
  const proven = (step: SidesStep, items: readonly string[]): CausedStep => {
    if (!step.isAlike && record !== undefined && items.some((id) => isUnsure(record, id))) {
      return { ...step, takes: 'asks', cause: 'unknown' };
    }
    const isBack = items.some((id) => !changed.has(id) && asker.isWritten(page, id));
    return !step.isAlike && step.takes === 'file' && isBack
      ? { ...step, takes: 'asks', cause: 'written' }
      : { ...step, cause: causeOf(page, step) };
  };
  return {
    front: proven(frontStep(page), [page.items.first]),
    steps: steps.map((step) => proven(step, itemsAt(page, step.project))),
  };
}

/** Front matter with its line end, or no text where a page has none. */
export const withEnd = (front: string) => (front === '' ? '' : `${front.trimEnd()}\n`);

/** The record of a file: that of its path, or of the path that it had before it moved. */
function recordOf(
  file: string,
  { last: { files }, moved = [] }: SidesSource,
): TextRecord | undefined {
  const from = moved.find(({ to }) => to === file)?.from;
  return files[file] ?? (from === undefined ? undefined : files[from]);
}

/** What both versions of a file have, or none where the ingest finds no change in the file. */
async function comparedPage(
  source: SidesSource,
  reading: Parameters<typeof changeOf>[0],
  compiles: FileCompiles,
  { name, text: compiled, ...rest }: CompiledFile,
): Promise<ComparedPage | undefined> {
  const { files, root } = source;
  const record = recordOf(name, source);
  const full = path.join(root, name);
  if (whyNotUtf8(await files.promises.readFile(full)) !== undefined) {
    return undefined;
  }
  const { held } = reading;
  const text = await readMarkdown(files.promises, full);
  const { spaced } = naming(name, () => wrapsTaken(held, name, text, compiled));
  const change = await changeOf(reading, compiles, { name, text: compiled, ...rest }, spaced);
  if (change.text === compiled && change.front === undefined) {
    return undefined;
  }
  const project = frontOf(compiled);
  const isPlain = held.writing.straightQuotes;
  const shared = sharedParts(name, { project: compiled, file: change.text }, record?.text, isPlain);
  return {
    file: name,
    ...shared,
    fronts: { project: withEnd(project), file: withEnd(change.front ?? project) },
    isInLines: held.writing.ownLines(undefined),
    items: pageItems(await compiles.marked(name), shared.versions.project.parts),
    record,
  };
}

/**
 * Settles each file that the project compiles and that differs from its compile, one after another. A
 * file that takes text of the project reads with that text in memory from then on. Its bytes on the
 * disk stay.
 *
 * @throws Error What stops the read of a file, with the file's path.
 */
export async function settledSides(source: SidesSource): Promise<SettledSides> {
  const { model, files, root, field, names, roles, moved = [] } = source;
  if (names.size === 0) {
    return nothingSettled();
  }
  const reads = files.promises;
  const linked = await withHeldLinks(model, reads, root, names, moved);
  const plan = await linkPlan(linked, { reads, root, field, names: [...names] }, []);
  const { files: written } = await comparedFiles(plan.model, field);
  const { reading } = await folderReading(plan.model, roles);
  const held = { reading, writing: await writingOf(plan.model) };
  const by = { held, leftOut: await leftOutItems(model, field, written) };
  const compiles = new FileCompiles(plan.model, field);
  const asker = new SidesAsker(source);
  const { texts, asRead, behind } = nothingSettled();
  for (const file of written.filter(({ name }) => names.has(name))) {
    const page = await comparedPage(source, by, compiles, file);
    const settled = page && (await takenPage(page, provenSteps(page, asker), asker));
    if (settled !== undefined) {
      const full = path.join(root, file.name);
      texts.set(file.name, settled.text);
      asRead.set(file.name, await reads.readFile(full));
      files.takeIn(full, textBytes(settled.text));
      behind.push(...(settled.isBehind ? [file.name] : []));
    }
  }
  return { questions: asker.questions, texts, asRead, behind, written: asker.written };
}
