/**
 * The files that an ingest leaves out since they hold the text of items in the Trash, and since no item
 * outside the Trash keeps their path. The project holds that text still.
 */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { placedLines, withoutNumbers } from '../compile/placed-lines.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { draftFolder, flatten } from '../project/project.ts';
import { plainOf, readAlone } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { folderReading } from './classify-folder.ts';
import type { FolderClassification } from './classify-folder.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { writingOf } from './compile-writing.ts';
import { FileCompiles } from './file-compiles.ts';
import { textsOf } from './front-holder.ts';
import { trashedLine } from './held-words.ts';
import { withLeftOut } from './left-out-model.ts';
import { leftOutPart } from './left-out-parts.ts';
import { readMarkdown } from './markdown-files.ts';
import type { StyleRoles } from './style-mapping.ts';
import { filesOut, settledFiles } from './unsure-files.ts';

/** A classification without the files of items in the Trash, and what to say of each. */
interface WithoutTrashed {
  classification: FolderClassification;
  /** The paths of those files. */
  trashed: string[];
  /** The line of each such file with other words than the items, or with fewer. */
  leftOut: string[];
  /** The line of each other one. */
  standing: string[];
}

/** The items in the Trash that keep each path, in binder order. */
function trashedByPath({ project }: EditingModel, field: string): Map<string, BinderItem[]> {
  const inTrash = flatten(project.binder.filter(({ type }) => type === 'TrashFolder'));
  return Map.groupBy(inTrash, ({ metadata }) => metadata?.custom[field] ?? '');
}

/**
 * The paragraphs of a file, each with the numbers that the compile writes before the same text. Such a number
 * goes by the place of the item in the Draft folder, and an item in the Trash has none.
 */
const withNumbersOf = (now: readonly string[], was: readonly string[], texts: readonly string[]) =>
  now.map(
    (words) =>
      was.find(
        (wrote) =>
          withoutNumbers(wrote) === withoutNumbers(words) &&
          texts.some((text) => wrote.includes(text) && words.includes(text)),
      ) ?? words,
  );

/** What the read of a file beside the items goes by. */
interface Reading {
  model: EditingModel;
  compiling: ScrivenerModel;
  held: HeldReading;
  field: string;
}

/** What a file holds of some items in the Trash, beside what the compile would write of them. */
async function partOf(
  { model, compiling, held, field }: Reading,
  file: string,
  text: string,
  items: readonly BinderItem[],
) {
  const place = { by: draftFolder(compiling.project).id, isUnder: true };
  const places = new Map(items.map(({ id }) => [id, place]));
  const taking = await withLeftOut(compiling, new Set(places.keys()), places);
  const marked = await new FileCompiles(taking, field).marked(file);
  const texts = (await Promise.all(items.map(({ id }) => textsOf(model, id))))
    .concat(items.map(({ title }) => [title ?? '']))
    .flat()
    .map((each) => each.trim())
    .filter((each) => each !== '');
  const readIn = (all: string) => readAlone(held, file, all).map(plainOf);
  const was = readIn(marked.text);
  const now = withNumbersOf(readIn(text), was, texts);
  const layouts = new Set(
    placedLines(marked).flatMap(({ isOwn, words }) => (isOwn ? [] : [words])),
  );
  const own = was.filter(
    (words) => !layouts.has(words) && texts.some((each) => words.includes(each)),
  );
  return {
    ...leftOutPart({ id: '', title: undefined, texts, inTrash: true }, was, now),
    isHeld: own.some((words) => now.includes(words)),
  };
}

/**
 * Takes the files out of a classification that hold the text of items in the Trash, where no other item
 * keeps their path.
 *
 * @param model - The project to take the files into.
 * @param source - The classification, and the model that compiles the project.
 * @param from - The reads of the files, the folder that their paths start from, and the custom field.
 * @param isKept - Whether an item outside the Trash keeps a path, or the compile writes the file.
 * @param roles - The style that each kind of Markdown means in the project.
 */
async function withoutTrashed(
  model: EditingModel,
  { classification, model: compiling }: ClassifiedSource,
  { reads, root, field }: { reads: FileReads; root: string; field: string },
  isKept: (file: string) => boolean,
  roles: StyleRoles,
): Promise<WithoutTrashed> {
  const byPath = trashedByPath(model, field);
  const found = classification.files.filter(({ file }) => byPath.has(file) && !isKept(file));
  const result: WithoutTrashed = { classification, trashed: [], leftOut: [], standing: [] };
  if (found.length === 0) {
    return result;
  }
  const { reading } = await folderReading(compiling, roles);
  const held = { reading, writing: await writingOf(compiling) };
  const by = { model, compiling, held, field };
  for (const { file } of found) {
    const text = await readMarkdown(reads, path.join(root, file));
    const items = byPath.get(file)!;
    const { isHeld, other, gone } = await partOf(by, file, text, items);
    if (isHeld) {
      const isChanged = other.length + gone.length > 0;
      result.trashed.push(file);
      (isChanged ? result.leftOut : result.standing).push(
        trashedLine(file, items, { other, gone }),
      );
    }
  }
  const { trashed } = result;
  return {
    ...result,
    classification: {
      ...classification,
      files: classification.files.filter(({ file }) => !trashed.includes(file)),
      ignored: [...(classification.ignored ?? []), ...trashed],
    },
  };
}

/** Where the files of an ingest are, and what of them the project holds. */
interface FilesFrom {
  reads: FileReads;
  root: string;
  field: string;
  /** The files that the project's compile writes. */
  held: ReadonlySet<string>;
  /** The items outside the Trash that keep each path. */
  byPath: ReadonlyMap<string, readonly BinderItem[]>;
}

/**
 * The files of a classification with each place settled, as `settledFiles` gives them, without those that
 * hold the text of items in the Trash.
 */
export async function settledOutsideTrash(
  model: EditingModel,
  classified: ClassifiedSource,
  { held, byPath, ...from }: FilesFrom,
  roles: StyleRoles,
) {
  const isKept = (file: string) => held.has(file) || byPath.has(file);
  const { classification, ...said } = await withoutTrashed(model, classified, from, isKept, roles);
  const settled = await settledFiles({ ...classified, classification }, from, held, roles);
  return {
    ...settled,
    ...said,
    leftOut: [...filesOut(classified, settled.questions), ...said.leftOut],
  };
}
