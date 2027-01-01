/** What the record keeps of the files that an ingest or an uncompile took in. */
import * as path from 'pathe';
import { markdownText } from '../markdown/markdown-files.ts';
import type { FileReads } from '../project/file-reads.ts';
import { utf8Text, whyNotUtf8 } from '../project/files.ts';
import type { SettledSides, SidesSource } from './settled-sides.ts';
import { sharedRecord } from './shared-record.ts';
import { textRecord } from './text-parts.ts';

/** The files that came in, and what the project then has of them. */
export interface CameIn {
  /** Reads the folder. A settled file can hold the text that it came in with. */
  reads: Pick<FileReads, 'readFile'>;
  /** The folder that the paths of the files start from. */
  root: string;
  /** The files, by their paths from the folder. */
  files: Iterable<string>;
  /** Those whose text the project has as a whole, but for the places that the settle kept back. */
  whole: readonly string[];
  /** What the settle of both sides came to. */
  sides: Pick<SettledSides, 'questions' | 'texts' | 'asRead'>;
  /** What the record had. */
  last: SidesSource['last'];
  /** Whether the compile writes plain punctuation alone. */
  isPlain: boolean;
  /** Gives the text that the project compiles each file to now. It runs only for a file that is not whole. */
  compiled: () => Promise<ReadonlyMap<string, string>>;
}

/**
 * What the record keeps of each file. A file that came in only in part has each block that the project now
 * shares with it, so that a later ingest can tell which side changed there.
 *
 * @returns What the record keeps of each file, by its path. None for a file that is not in UTF-8.
 */
export async function newRecords({
  reads,
  root,
  files,
  whole,
  sides: { questions, texts, asRead },
  last,
  isPlain,
  compiled,
}: CameIn): Promise<Map<string, string>> {
  const isWhole = new Set(whole);
  const open = new Set(questions.flatMap(({ file, taken }) => (taken === undefined ? [file] : [])));
  const records = new Map<string, string>();
  let now: ReadonlyMap<string, string> | undefined;
  for (const file of files) {
    const bytes = asRead.get(file) ?? (await reads.readFile(path.join(root, file)));
    if (whyNotUtf8(bytes) !== undefined) {
      continue;
    }
    const text = markdownText(utf8Text(bytes).text);
    if (isWhole.has(file) && !open.has(file)) {
      records.set(file, textRecord(file, text));
      continue;
    }
    const project = isWhole.has(file) ? texts.get(file) : (now ??= await compiled()).get(file);
    // With no compile, nothing knows what the project has of the file.
    const was = project === undefined ? undefined : last.files[file]?.text;
    records.set(file, sharedRecord(file, { project: project ?? '', file: text }, was, isPlain));
  }
  return records;
}
