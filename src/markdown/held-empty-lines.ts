/**
 * The empty lines that the compile writes otherwise in a file that the project compiles already. The
 * project with the file's changes in it writes the file, so the two texts say which lines differ.
 */
import { matches } from '../compare/diff.ts';
import type { ClassifiedFile, FolderClassification } from './classify-folder.ts';
import type { ChangeKind } from './change-kinds.ts';
import { LOST_LINE, MORE_LINE } from './written-ends.ts';
import { formWords } from './written-forms.ts';
import type { Form } from './written-marks.ts';

/** The empty lines of a file that the compile writes otherwise. */
export interface HeldEmptyLines {
  /** Each line of the file, from 1, that the compile writes more empty lines before. */
  more: number[];
  /** Each line of the file, from 1, that the compile writes fewer empty lines before. */
  fewer: number[];
  /** The end of the file, where the compile writes more or fewer line breaks there. */
  end?: 'lastLineLost' | 'lastLineAdded';
}

/** A word of a text: how many line breaks stand before it, and the line that it is on, from 1. */
interface PlacedWord {
  word: string;
  breaks: number;
  line: number;
}

/** A word, without the bars of a table. The compile writes those that a short row of a file lacks. */
const WORD = /[^\s|]+/g;

/** A line of a quote that holds its marks alone, which reads as an empty line of the quote. */
const MARKS_ALONE = /^[ \t]*>[> \t]*$/gm;

/** As many spaces as a text has characters, so that each place after it stays. */
const blank = (text: string) => ' '.repeat(text.length);

/** How many line breaks a text has. */
const breaksIn = (text: string) => text.split('\n').length - 1;

/** The words of a text, and how many line breaks stand after the last one. */
function wordsOf(text: string): { words: PlacedWord[]; end: number } {
  const words: PlacedWord[] = [];
  let line = 1;
  let from = 0;
  for (const { 0: word, index } of text.replaceAll(MARKS_ALONE, blank).matchAll(WORD)) {
    const breaks = breaksIn(text.slice(from, index));
    line += breaks;
    words.push({ word, breaks, line });
    from = index + word.length;
  }
  return { words, end: breaksIn(text.slice(from)) };
}

/** How many empty lines stand before a word. The first word of a text ends no line before it. */
const emptyBefore = ({ breaks }: PlacedWord, at: number): number =>
  at === 0 ? breaks : Math.max(breaks - 1, 0);

/**
 * The empty lines of a file that the compile writes otherwise. It compares the places where the words
 * on both sides are the same. Elsewhere the file has a change that stays out, which the ingest names.
 *
 * @param text - The file's text.
 * @param compiled - The file as the compile writes it, with the changes that come in.
 */
export function heldEmptyLines(text: string, compiled: string): HeldEmptyLines {
  const [file, written] = [wordsOf(text), wordsOf(compiled)];
  const lines: HeldEmptyLines = { more: [], fewer: [] };
  const runs = matches(
    file.words.map(({ word }) => word),
    written.words.map(({ word }) => word),
  );
  for (const { a, b, length } of runs) {
    // The word before a run differs, but for a run that starts both texts.
    for (let at = a === 0 && b === 0 ? 0 : 1; at < length; at += 1) {
      const word = file.words[a + at]!;
      const change = emptyBefore(written.words[b + at]!, b + at) - emptyBefore(word, a + at);
      if (change !== 0) {
        lines[change > 0 ? 'more' : 'fewer'].push(word.line);
      }
    }
  }
  const last = runs.at(-1);
  const isSameEnd =
    last !== undefined &&
    last.a + last.length === file.words.length &&
    last.b + last.length === written.words.length;
  if (isSameEnd && file.end !== written.end) {
    lines.end = written.end < file.end ? 'lastLineLost' : 'lastLineAdded';
  }
  return lines;
}

/** The empty lines of a file, without those before some lines, where the compile writes fewer. */
export const withoutLines = (
  { fewer, ...others }: HeldEmptyLines,
  lines: readonly number[] = [],
): HeldEmptyLines => ({ ...others, fewer: fewer.filter((line) => !lines.includes(line)) });

/** What to say of the end of a file. */
const END_WORDS = { lastLineLost: LOST_LINE, lastLineAdded: MORE_LINE };

/** What to say of the empty lines of a file, one text for each kind. */
export const emptyLineWords = ({ more, fewer, end }: HeldEmptyLines): string[] => [
  ...formWords({ fewer, more }, { linesBefore: 0 }),
  ...(end === undefined ? [] : [END_WORDS[end]]),
];

/** The forms that the read of a file alone tells of its empty lines. */
const LINE_FORMS: readonly Form[] = ['sections', 'fewer', 'more', 'tightened'];

/** The kinds of change that the read of a file alone tells of its empty lines. */
const OF_EMPTY_LINES: ReadonlySet<ChangeKind> = new Set<ChangeKind>([
  ...LINE_FORMS,
  'lastLineLost',
  'lastLineAdded',
]);

/** A file that says of its empty lines what the compile writes. */
function byLines(file: ClassifiedFile, lines: HeldEmptyLines): ClassifiedFile {
  const { otherwise = [], changes = [], ...others } = file;
  const gone = changes.filter(({ kind }) => OF_EMPTY_LINES.has(kind));
  const forms = Object.fromEntries(
    LINE_FORMS.map((form) => [form, gone.find(({ kind }) => kind === form)?.lines]),
  );
  const wordsGone = new Set([...formWords(forms, { linesBefore: 0 }), ...Object.values(END_WORDS)]);
  const { more, fewer, end } = lines;
  const words = [...otherwise.filter((each) => !wordsGone.has(each)), ...emptyLineWords(lines)];
  if (words.length === 0) {
    return others;
  }
  return {
    ...others,
    otherwise: words,
    changes: [
      ...changes.filter((each) => !gone.includes(each)),
      ...(fewer.length > 0 ? [{ kind: 'fewer' as const, lines: fewer }] : []),
      ...(more.length > 0 ? [{ kind: 'more' as const, lines: more }] : []),
      ...(end === undefined ? [] : [{ kind: end, lines: [] }]),
    ],
  };
}

/**
 * A classification where each file that the project compiles already says of its empty lines what the
 * compile writes, once the changes of the file are in. The read of such a file alone tells what a new
 * file would lose.
 *
 * @param classification - The classification, as `classifyFolder` gives it.
 * @param emptyLines - The empty lines by the file's path from the folder, as `ingestByRules` gives them.
 */
export const withHeldEmptyLines = (
  classification: FolderClassification,
  emptyLines: ReadonlyMap<string, HeldEmptyLines>,
): FolderClassification => ({
  ...classification,
  files: classification.files.map((file) => {
    const lines = emptyLines.get(file.file);
    return lines === undefined ? file : byLines(file, lines);
  }),
});
