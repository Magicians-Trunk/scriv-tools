/**
 * The kinds of change that the compile makes to the files of a classified folder, for the review of an
 * ingest: how many files each has, in plain words, and one place of the person's own files before and
 * after. The text after is what the compile writes, from a copy of the project in memory with the
 * ingest in it.
 */
import * as path from 'pathe';
import { withEdits } from '../compile/apply-change-set.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { matches } from '../compare/diff.ts';
import type { EditingModel } from '../edit/editable.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import { countedReads } from '../project/counted-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { LookedThrough } from '../project/looking-through.ts';
import { readModel, withMarkdownStyle } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { saveProject } from '../project/save.ts';
import type { ChangeKind, FileChange } from './change-kinds.ts';
import { kindWords } from './change-kinds.ts';
import type { FolderClassification } from './classify-folder.ts';
import type { IngestedByRules } from './ingest-by-rules.ts';
import { readMarkdown } from './markdown-files.ts';

/** One place of a file, as the file has it and as the compile writes it. */
export interface ChangeExample {
  /** The file, by its path from the folder. */
  file: string;
  /** Its lines there. */
  was: string;
  /** The lines that the compile writes there. */
  now: string;
}

/** A kind of change that the compile makes to files. */
export interface ChangedKind {
  /** Which kind it is, so that a caller can tell kinds apart with no read of the words. */
  kind: ChangeKind;
  /** What happens to the file, in plain words. */
  says: string;
  /** Whether a reader of the Markdown sees the same document. */
  keepsMeaning: boolean;
  /** The files that have it, by their paths from the folder. */
  files: string[];
  /** A place of it. None for a change that no line shows, such as that of the line breaks. */
  example?: ChangeExample;
}

/** What `changedKinds` reads of an ingest that nothing saved. Its compile says how many items it read. */
export interface TriedIngest extends LookedThrough {
  /** The project with the ingest in it, and its documents. */
  editing: EditingModel;
  /** What the ingest came to. */
  ingested: Pick<IngestedByRules, 'documents' | 'edits' | 'formats'>;
  /** The model that read the folder. */
  model: ScrivenerModel;
  /** How the folder reads for the project, which the ingest went by. */
  classification: FolderClassification;
  /** The folder that the paths of the classification's files start from. */
  root: string;
  /** The ID of the custom field that holds each path. */
  field: string;
}

/** How many files of a kind the choice of its example looks at. */
const LOOKED_AT = 12;

/** The text of each file that the project with the ingest in it compiles to, by its path. */
async function textsAfter({
  editing,
  ingested: { documents: changed, edits, formats },
  model,
  field,
  onLooked,
}: TriedIngest): Promise<ReadonlyMap<string, string>> {
  const copy = copyInMemory(editing.project);
  await saveProject(copy, {
    documents: await withEdits(editing, changed, edits),
    ...(formats ? { formats } : {}),
  });
  const { fileType, name, markdown } = model.format;
  const read = withMarkdownStyle(await readModel(copy, { format: name, fileType }), markdown);
  const documents = countedReads(read.documents, copy, onLooked);
  const { files } = await compileFiles({ ...read, documents, order: model.order }, field);
  return new Map(files.map((file) => [file.name, file.text]));
}

/**
 * The text of each file that the project with an ingest in it compiles to, by its path from the folder. None
 * where the compile stops, as an old item can stop it.
 */
export async function textsIfCompiled(tried: TriedIngest): Promise<ReadonlyMap<string, string>> {
  try {
    return await textsAfter(tried);
  } catch {
    return new Map();
  }
}

/** A stretch of lines that two texts do not share, by its place in each. */
interface Stretch {
  was: { start: number; end: number };
  now: { start: number; end: number };
}

/** Whether no line has text. */
const areEmpty = (lines: readonly string[]) => lines.every((line) => line.trim() === '');

/** Lines as a text, from the first one with text to the last. */
const textLines = (lines: readonly string[]) =>
  lines
    .slice(
      lines.findIndex((line) => line.trim() !== ''),
      lines.findLastIndex((line) => line.trim() !== '') + 1,
    )
    .join('\n');

/** A stretch without the lines at its ends that both texts have. */
function trimmed(was: readonly string[], now: readonly string[], stretch: Stretch): Stretch {
  let [start, end, nowStart, nowEnd] = [
    stretch.was.start,
    stretch.was.end,
    stretch.now.start,
    stretch.now.end,
  ];
  while (start < end && nowStart < nowEnd && was[start] === now[nowStart]) {
    start += 1;
    nowStart += 1;
  }
  while (start < end && nowStart < nowEnd && was[end - 1] === now[nowEnd - 1]) {
    end -= 1;
    nowEnd -= 1;
  }
  return { was: { start, end }, now: { start: nowStart, end: nowEnd } };
}

/** The stretches of lines that differ between two texts, in order. Empty lines part none of them. */
function stretches(was: readonly string[], now: readonly string[]): Stretch[] {
  // Each line of text that both have.
  const same = matches(was, now).flatMap(({ a, b, length }) =>
    Array.from({ length }, (_, at) => ({ a: a + at, b: b + at })).filter(
      (at) => was[at.a]!.trim() !== '',
    ),
  );
  const starts = [{ a: 0, b: 0 }, ...same.map(({ a, b }) => ({ a: a + 1, b: b + 1 }))];
  const ends = [...same, { a: was.length, b: now.length }];
  return starts
    .map((start, at) =>
      trimmed(was, now, {
        was: { start: start.a, end: ends[at]!.a },
        now: { start: start.b, end: ends[at]!.b },
      }),
    )
    .filter((each) => each.was.end - each.was.start + each.now.end - each.now.start > 0);
}

/** The lines of a place, and the line of text on each side of it. */
function withLinesBeside(lines: readonly string[], { start, end }: Stretch['was']): string {
  const before = lines.slice(0, start).findLastIndex((line) => line.trim() !== '');
  const after = lines.findIndex((line, at) => at >= end && line.trim() !== '');
  return lines.slice(Math.max(before, 0), after === -1 ? lines.length : after + 1).join('\n');
}

/**
 * The place of a change in a file. None where the file has the lines there that the compile writes,
 * or where the compile writes that text at another place.
 */
function exampleIn(
  file: string,
  was: readonly string[],
  now: readonly string[],
  changed: readonly number[],
): ChangeExample | undefined {
  // An empty line that goes or comes stands right beside the line that the change names.
  const stretch = stretches(was, now).find(({ was: { start, end } }) =>
    changed.some((line) => line >= start && line <= end + 1),
  );
  if (stretch === undefined) {
    return undefined;
  }
  const lines = was.slice(stretch.was.start, stretch.was.end);
  const written = now.slice(stretch.now.start, stretch.now.end);
  if (areEmpty(lines) && areEmpty(written)) {
    const beside = {
      was: withLinesBeside(was, stretch.was),
      now: withLinesBeside(now, stretch.now),
    };
    return { file, ...beside };
  }
  return areEmpty(lines) || areEmpty(written)
    ? undefined
    : { file, was: textLines(lines), now: textLines(written) };
}

/** The shortest place of a kind of change, of those in the first files that have it. */
async function shortest(
  reads: FileReads,
  root: string,
  texts: ReadonlyMap<string, string>,
  changes: readonly { file: string; lines: readonly number[] }[],
): Promise<ChangeExample | undefined> {
  const examples: ChangeExample[] = [];
  for (const { file, lines } of changes.slice(0, LOOKED_AT)) {
    const now = texts.get(file);
    const example =
      now === undefined
        ? undefined
        : exampleIn(
            file,
            (await readMarkdown(reads, path.join(root, file))).split('\n'),
            now.split('\n'),
            lines,
          );
    examples.push(...(example ? [example] : []));
  }
  const lengthOf = ({ was, now }: ChangeExample) => was.length + now.length;
  return examples.toSorted((one, other) => lengthOf(one) - lengthOf(other)).at(0);
}

/**
 * The kinds of change that the compile makes to the files of a folder that an ingest takes in and
 * nobody edits, the kind of the most files first. Where the compile stops, on any item of the project,
 * no kind has a place. It writes nothing. The project is in memory only.
 *
 * @param tried - The ingest, which nothing saved.
 * @returns Each kind, with its files and a place of it. None where each file comes back as it is.
 * @throws Error When the read of a file of the folder fails, as the files give it.
 */
export async function changedKinds(tried: TriedIngest): Promise<ChangedKind[]> {
  const { classification, model, root } = tried;
  const byKind = new Map<ChangeKind, (FileChange & { file: string })[]>();
  for (const { file, changes = [] } of classification.files) {
    for (const change of changes) {
      byKind.set(change.kind, [...(byKind.get(change.kind) ?? []), { ...change, file }]);
    }
  }
  if (byKind.size === 0) {
    return [];
  }
  const texts = await textsIfCompiled(tried);
  const kinds: ChangedKind[] = [];
  for (const [kind, changes] of byKind) {
    const example = await shortest(model.project.files.promises, root, texts, changes);
    const { says, keepsMeaning } = kindWords(kind, model.format.markdown);
    kinds.push({
      kind,
      says,
      keepsMeaning,
      files: changes.map(({ file }) => file),
      ...(example ? { example } : {}),
    });
  }
  return kinds.toSorted((one, other) => other.files.length - one.files.length);
}
