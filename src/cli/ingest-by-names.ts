/**
 * `item ingest` with no settings of a Source step: each file goes to the item whose ID its name has, or whose
 * custom field holds its path, and takes the place of its text.
 */
import * as path from 'pathe';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { terminalAnswers } from '@magicians/command-line/questions';
import type { Asking } from '@magicians/command-line/questions';
import type { Selector } from '../binder/selector.ts';
import { behindLine, openSideLine, replacedLine } from '../both-sides/side-questions.ts';
import { textRecord } from '../both-sides/text-parts.ts';
import type { TextRecords } from '../both-sides/text-records.ts';
import { settledItems } from '../both-sides/whole-items.ts';
import type { WholeSides } from '../both-sides/whole-items.ts';
import type { FileType } from '../compile/file-type.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { takeInFormat, takeInOutside } from '../compile/take-in.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { EditingModel } from '../edit/editable.ts';
import { stillAsRead } from '../git/still-as-read.ts';
import { ingestMarkdown } from '../markdown/ingest.ts';
import type { Ingested, Renamed } from '../markdown/ingested.ts';
import { markdownFiles, readMarkdown } from '../markdown/markdown-files.ts';
import { rawStyleLine } from '../markdown/raw-style.ts';
import { isFolderThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import { readModel } from '../project/model.ts';
import type { ReadProject } from '../project/open-project.ts';
import { flatten } from '../project/project.ts';
import { askedFormat, rolesOf } from './args.ts';
import { brokenLinkLine, withoutBrokenLinks } from './broken-links.ts';
import { inCommandWords } from './command-words.ts';
import { outsidePictures } from './outside-pictures.ts';
import { checkReadings, givenReadings } from './reading-questions.ts';
import { saveEdits } from './saving.ts';
import type { SaveOutput } from './saving.ts';
import { onlyItem } from './selected.ts';
import { askingSides, checkSides, howToChoose } from './side-questions.ts';

/** What the ingest takes of the command's input. */
interface NamesInput extends SaveOutput, Pick<Asking, 'no-input'> {
  path: string;
  format?: string | undefined;
  'file-type'?: FileType | undefined;
  mapping?: string | undefined;
  field?: string | undefined;
  reading: readonly string[];
  side: readonly string[];
}

/** The project that the files go into, and the item that new ones go under. */
interface NamesInto {
  held: ReadProject;
  model: EditingModel;
  selector: Selector;
}

/** The path of a file once one file or folder has its new name. */
function afterRename(file: string, { from, to }: Renamed): string {
  const inside = path.relative(from, file);
  return inside.startsWith('..') ? file : path.join(to, inside);
}

/** What the record keeps of each file, by the path from `root` that the file has after the ingest. */
async function recordsOf(
  reads: FileReads,
  root: string,
  { renames }: Ingested,
  { questions }: WholeSides,
  files: readonly string[],
): Promise<Map<string, string>> {
  const open = new Set(questions.flatMap(({ file, taken }) => (taken === undefined ? [file] : [])));
  const records = new Map<string, string>();
  for (const file of files.filter((each) => !open.has(each))) {
    const now = path.relative(root, renames.reduce(afterRename, path.join(root, file)));
    records.set(now, textRecord(now, await readMarkdown(reads, path.join(root, file))));
  }
  return records;
}

/** Settles the items whose text the files replace, by what the order's record has of them. */
async function itemsSettled(
  model: EditingModel,
  ingested: Ingested,
  {
    root,
    before,
    last,
  }: { root: string; before: ReadonlySet<string>; last: TextRecords | undefined },
  args: NamesInput,
): Promise<WholeSides> {
  const answers = terminalAnswers();
  try {
    const asking = askingSides(args, answers);
    const read = (file: string) =>
      readMarkdown(model.project.files.promises, path.join(root, file));
    const settled = await settledItems({ model, ingested, before, read, last, ...asking });
    checkSides(asking.answers, settled.questions);
    return settled;
  } finally {
    answers.close();
  }
}

/**
 * How the compile writes lists, which says what list numbers a file loses. None where no compile can
 * run, such as in a project that never had one: the files come in all the same.
 */
async function listStyle(
  held: ReadProject,
  asked: ReturnType<typeof askedFormat>,
  { ordered }: OrderReader,
): Promise<MarkdownStyle | undefined> {
  try {
    const { format } = await ordered(await readModel(held, asked));
    return format.markdown;
  } catch {
    return undefined;
  }
}

/** Runs `item ingest` where nothing sets rules for the files. */
export async function runIngestByNames(
  { held, model, selector }: NamesInto,
  order: OrderReader,
  args: NamesInput,
): Promise<ExitCode> {
  // With no rules, no file has a place that reads in two ways.
  checkReadings(givenReadings(args.reading), { files: [] }, new Set());
  const parent = await onlyItem(model, selector);
  const files = path.resolve(args.path);
  const stopOnChanges = await stillAsRead(held.dir, () => markdownFiles(held.fileSystem, files));
  await takeInOutside(held, [files]);
  const roles = await rolesOf(model, args.mapping);
  const asked = askedFormat(args);
  await takeInFormat(held, asked);
  const before = new Set(flatten(model.project.binder).map(({ id }) => id));
  const made = await ingestMarkdown(
    model,
    parent,
    files,
    roles,
    args.field,
    undefined,
    asked,
    await listStyle(held, asked, order),
  );
  // Each path shows as the command line gave the folder, as given or in full.
  const shown = (file: string) => path.join(args.path, path.relative(files, file));
  const reads = held.files.promises;
  const isFolder = await isFolderThere(reads, files);
  const root = isFolder ? files : path.dirname(files);
  const last = await order.lastTexts?.(root);
  const sides = await itemsSettled(model, made, { root, before, last }, args);
  const { ingested, questions } = sides;
  const { broken } = await withoutBrokenLinks(
    held.fileSystem,
    isFolder ? await markdownFiles(held.fileSystem, files) : [],
    (file) => file,
  );
  const open = questions.filter(({ taken }) => taken === undefined);
  const leftOut = [
    ...broken.map((file) => brokenLinkLine(path.relative(root, file))),
    ...open.map((question) => openSideLine(question, howToChoose(args)(question))),
  ];
  const cameIn = (await markdownFiles(reads, files)).map((file) => path.relative(root, file));
  const more = {
    renamed: ingested.renames.map(({ to }) => shown(to)),
    ...(leftOut.length > 0 ? { leftOut } : {}),
    ...(questions.length > 0 ? { sides: questions } : {}),
    ...(sides.replaced.length > 0 ? { replaced: sides.replaced } : {}),
  };
  const records =
    last === undefined
      ? new Map<string, string>()
      : await recordsOf(reads, root, ingested, sides, cameIn);
  await saveEdits(model, ingested, args, more, {
    beforeSave: order.beforeSave,
    cameIn,
    texts: { records, kept: new Map() },
    notes: [
      ...(ingested.rawStyle ? [rawStyleLine(ingested.rawStyle)] : []),
      ...(ingested.left ?? []),
      ...sides.replaced.map(replacedLine),
      ...sides.behind.map(behindLine),
    ],
    warnings: [...outsidePictures(held), ...leftOut],
    lastly: () => inCommandWords(() => stopOnChanges(held)),
    saved: async () => {
      for (const { from, to } of args['dry-run'] ? [] : ingested.renames) {
        await held.fileSystem.rename(from, to);
      }
    },
  });
  for (const { to } of args.json || args.quiet ? [] : ingested.renames) {
    process.stdout.write(`${shown(to)}\n`);
  }
  return leftOut.length > 0 ? EXIT.failed : EXIT.done;
}
