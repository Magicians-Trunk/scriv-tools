/** A compiled file that is there, with its text now. */
import type { OtherFile } from './gone-sections.ts';
import type { OwnText, ToolFile } from './tool-words.ts';
import type { UnsureWords } from './change-set.ts';
import type { MarkedFile } from './compile-files.ts';
import { fileNames } from './label-names.ts';
import type { NoteNames } from './footnote-labels.ts';
import { plainFile } from './plain-file.ts';
import type { UncompileInput } from './uncompile-input.ts';

/** A compiled file that the repository holds, as the uncompile reads it. */
export interface ThereFile extends ToolFile {
  /** The file as the compile at the last commit wrote it. */
  file: MarkedFile;
  /** Its path now. */
  now: string;
  /** What names its footnotes, on the first call for them. */
  notes: () => NoteNames;
  /** Its text now, with the names that its footnotes have there. */
  text: string;
  /** Its text as a tool after Write left it, where one changed it. */
  rewritten: string | undefined;
}

/** Whether two stretches of words that can't be told apart are the same, in the same file. */
const sameWords = (one: UnsureWords, other: UnsureWords) =>
  one.file === other.file && one.tool === other.tool && one.now === other.now;

/** A compiled file with its text now. */
export function thereFile(
  file: MarkedFile,
  now: string,
  text: string,
  { base, takeWords = [] }: UncompileInput,
  rewritten = plainFile(base?.(file.name) ?? file.marked.text),
): ThereFile {
  const { marked } = file;
  let names: NoteNames | undefined;
  const notes = () => (names ??= fileNames(marked, text));
  // Each footnote of the compile at the last commit has its name there already.
  const named = (each: string) => (each === marked.text ? each : notes().named(each));
  return {
    file,
    now,
    notes,
    text,
    marked,
    rewritten: rewritten === plainFile(marked.text) ? undefined : rewritten,
    piped: named(rewritten),
    markdown: named(text),
    takes: (words) => takeWords.some((each) => sameWords(each, { file: now, ...words })),
  };
}

/** Each compiled file that is there, for what a fix in another file does to it. */
export const otherFiles = (there: readonly ThereFile[], own: readonly OwnText[]): OtherFile[] =>
  there.map(({ file: { name }, now, marked }, at) => ({
    name,
    file: now,
    was: marked.text,
    now: own[at]!.markdown,
  }));
