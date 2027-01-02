/**
 * The files of an ingest without the text that items in the Trash hold, where no item outside the Trash
 * keeps the file's path. The project holds that text still.
 */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { placedLines } from '../compile/placed-lines.ts';
import type { EditingModel } from '../edit/editable.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { draftFolder, flatten } from '../project/project.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { plainOf, readAlone } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { folderReading } from './classify-folder.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { writingOf } from './compile-writing.ts';
import { FileCompiles } from './file-compiles.ts';
import { textsOf } from './front-holder.ts';
import { stayLines, trashedLine } from './held-words.ts';
import { withLeftOut } from './left-out-model.ts';
import { worded } from './left-out-parts.ts';
import { readMarkdown } from './markdown-files.ts';
import { markdownTree } from './markdown-tree.ts';
import type { StyleRoles } from './style-mapping.ts';
import { besideTrashed, partedFile, sourceOf, withGone } from './trashed-words.ts';
import type { TrashedText } from './trashed-words.ts';
import { filesOut, settledFiles } from './unsure-files.ts';

/** The items in the Trash that keep each path, in binder order. */
function trashedByPath({ project }: EditingModel, field: string): Map<string, BinderItem[]> {
  const inTrash = flatten(project.binder.filter(({ type }) => type === 'TrashFolder'));
  return Map.groupBy(inTrash, ({ metadata }) => metadata?.custom[field] ?? '');
}

/** What the read of a file beside the items goes by. */
interface Reading {
  model: EditingModel;
  compiling: ScrivenerModel;
  held: HeldReading;
  field: string;
  /** The items in the Trash that keep each path. */
  trashed: ReadonlyMap<string, BinderItem[]>;
}

/** The item of each block of a compile, by the block's words with its marks. */
function blocksOf(marked: BoundText, items: readonly BinderItem[]): Map<string, BinderItem> {
  const lines = placedLines(marked).filter(({ isOwn }) => isOwn);
  return new Map(
    markdownTree(marked.text).children.flatMap((node) => {
      const end = node.position!.end.offset!;
      const line = lines.findLast((each) => each.start < end);
      const item = items.find(({ id }) => id === line?.item);
      return item ? [[sourceOf(marked.text, node), item] as const] : [];
    }),
  );
}

/** What the items in the Trash that keep a file's path hold of it. */
async function trashedText(
  { model, compiling, held, field, trashed }: Reading,
  file: string,
): Promise<TrashedText> {
  const items = trashed.get(file)!;
  const place = { by: draftFolder(compiling.project).id, isUnder: true };
  const places = new Map(items.map(({ id }) => [id, place]));
  const taking = await withLeftOut(compiling, new Set(places.keys()), places);
  const marked = await new FileCompiles(taking, field).marked(file);
  const texts = await Promise.all(items.map(({ id }) => textsOf(model, id)));
  return {
    items: items.map((item, at) => ({ item, texts: worded(texts[at]!) })),
    paragraphs: worded(readAlone(held, file, marked.text).map(plainOf)),
    blocks: blocksOf(marked, items),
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

/** What the items in the Trash hold of each file whose path no other item keeps, by the file's path. */
async function trashedTexts(
  model: EditingModel,
  { classification, model: compiling }: ClassifiedSource,
  { field, held: written, byPath }: FilesFrom,
  roles: StyleRoles,
): Promise<{ texts: Map<string, TrashedText>; held: HeldReading }> {
  const trashed = trashedByPath(model, field);
  const { reading } = await folderReading(compiling, roles);
  const held = { reading, writing: await writingOf(compiling) };
  const texts = new Map<string, TrashedText>();
  for (const { file, stops } of classification.files) {
    const isKept = written.has(file) || byPath.has(file);
    if (trashed.has(file) && !isKept && stops.length === 0) {
      texts.set(file, await trashedText({ model, compiling, held, field, trashed }, file));
    }
  }
  return { texts, held };
}

/**
 * The files of a classification with each place settled, as `settledFiles` gives them, without the text
 * that items in the Trash hold, where no other item keeps the file's path. A file with no other text stays
 * out as a whole.
 *
 * @param model - The project to take the files into.
 * @param classified - The classification, and the model that compiles the project.
 * @param from - Where the files are, and what of them the project holds.
 * @param roles - The style that each kind of Markdown means in the project.
 */
export async function settledOutsideTrash(
  model: EditingModel,
  classified: ClassifiedSource,
  from: FilesFrom,
  roles: StyleRoles,
) {
  const { classification } = classified;
  const { texts, held } = await trashedTexts(model, classified, from, roles);
  const said: Record<'trashed' | 'parted' | 'leftOut' | 'standing', string[]> = {
    trashed: [],
    parted: [],
    leftOut: [],
    standing: [],
  };
  const read = new Map<string, { text: string; now: string[] }>();
  for (const each of classification.files) {
    const trashed = texts.get(each.file);
    if (trashed === undefined) {
      continue;
    }
    const text = await readMarkdown(from.reads, path.join(from.root, each.file));
    const now = worded(readAlone(held, each.file, text).map(plainOf));
    read.set(each.file, { text, now });
    if (partedFile(text, each, trashed, held.writing).file === undefined) {
      const part = besideTrashed(now, trashed);
      const isChanged = part.other.length + part.gone.length > 0;
      const items = trashed.items.map(({ item }) => item);
      said.trashed.push(each.file);
      said[isChanged ? 'leftOut' : 'standing'].push(trashedLine(each.file, items, part));
    }
  }
  const { trashed } = said;
  const outside = {
    ...classification,
    files: classification.files.filter(({ file }) => !trashed.includes(file)),
    ignored: [...(classification.ignored ?? []), ...trashed],
  };
  const source = { ...classified, classification: outside };
  const settled = await settledFiles(source, from, from.held, roles);
  const files = settled.classification.files.map((each) => {
    const own = texts.get(each.file);
    if (own === undefined) {
      return each;
    }
    const { text, now } = read.get(each.file)!;
    const parted = partedFile(text, each, own, held.writing);
    if (parted.held.length > 0) {
      said.parted.push(each.file);
      const { leftOut, standing } = stayLines(each.file, withGone(parted.held, now, own));
      said.leftOut.push(...leftOut);
      said.standing.push(...standing);
    }
    return parted.file ?? each;
  });
  return {
    ...settled,
    ...said,
    classification: { ...settled.classification, files },
    leftOut: [...filesOut(classified, settled.questions), ...said.leftOut],
  };
}
