/** What the order hears of the files that an ingest and an uncompile took in, for its record. */
import * as path from 'pathe';
import { newRecords } from '../both-sides/new-records.ts';
import type { SettledSides } from '../both-sides/settled-sides.ts';
import { withoutOpenSides } from '../both-sides/side-questions.ts';
import type { TextRecords } from '../both-sides/text-records.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import { textsIfCompiled } from '../markdown/changed-kinds.ts';
import type { TriedIngest } from '../markdown/changed-kinds.ts';
import { writingOf } from '../markdown/compile-writing.ts';
import type { IngestedByRules, ingestByRules } from '../markdown/ingest-by-rules.ts';
import type { FileIn } from '../uncompile/apply-uncompile.ts';
import type { UncompileRead } from '../uncompile/read-uncompile.ts';
import type { ReadBySides } from '../uncompile/uncompile-sides.ts';

/** What the order hears of the files that came in. A dry run keeps no record, so it makes none. */
export async function ingestTaken(
  tried: Omit<TriedIngest, 'field'> & {
    field: string | undefined;
    ingested: Awaited<ReturnType<typeof ingestByRules>>;
  },
  sides: SettledSides & { last: TextRecords | undefined },
  files: readonly string[],
  isDry: boolean | undefined,
) {
  const { ingested, model, root, field } = tried;
  const { questions, texts, last } = sides;
  const records =
    isDry || last === undefined || field === undefined || ingested.problems.length > 0
      ? new Map<string, string>()
      : await newRecords({
          reads: model.project.files.promises,
          root,
          files: new Set(files),
          whole: ingested.cameWhole,
          sides,
          last,
          isPlain: (await writingOf(model)).straightQuotes,
          compiled: () => textsIfCompiled({ ...tried, field }),
        });
  return {
    updated: withoutOpenSides(questions, ingested.updated),
    texts: { records, kept: texts },
  };
}

/** The files that come in: each that no question stops, and that holds no text of items in the Trash. */
export const filesIn = (
  { files }: { files: readonly { file: string }[] },
  { questions, trashed }: Pick<IngestedByRules, 'questions' | 'trashed'>,
): string[] =>
  files
    .map(({ file }) => file)
    .filter((file) => !trashed.includes(file) && !questions.some((each) => each.file === file));

/** The files that come in whole, and what the record keeps of each file that changed the project. */
export async function uncompileTaken(
  read: UncompileRead,
  { report, sides: { questions } }: { report: DriftReport; sides: Pick<ReadBySides, 'questions'> },
  last: TextRecords,
  cameIn: readonly FileIn[],
  texts: ReadonlyMap<string, string>,
): Promise<{ whole: FileIn[]; records: Map<string, string> }> {
  const { models, given } = read;
  const open = new Set(questions.flatMap(({ file, taken }) => (taken === undefined ? [file] : [])));
  const whole = cameIn.filter(({ file }) => !open.has(file));
  const inFolder = (file: string) => path.relative(given.output, file);
  const now = new Map([...texts].map(([file, text]) => [inFolder(file), text]));
  const changed = [
    ...report.changes.map(({ file }) => inFolder(file)),
    ...cameIn.map(({ file }) => file),
    ...questions.map(({ file }) => file),
  ];
  const wholeFiles = whole.map(({ file }) => file);
  // A file with no record has one only once the project has all its changes. Until then, the last commit
  // says what both sides had.
  const recorded = new Set([...Object.keys(last.files), ...wholeFiles]);
  const records = await newRecords({
    reads: models.held.files.promises,
    root: given.output,
    files: new Set(changed.filter((file) => now.has(file) && recorded.has(file))),
    whole: wholeFiles,
    sides: { questions, texts: new Map(), asRead: new Map() },
    last,
    isPlain: (await writingOf(models.model)).straightQuotes,
    compiled: async () => now,
  });
  return { whole, records };
}
