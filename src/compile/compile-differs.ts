/** Where the compile of a project differs from the files, and whether the project's own changes are why. */
import { unescapeEmphasis } from '../rtf/markdown-escapes.ts';
import { plainFile } from './plain-file.ts';
import { pipedNow } from './settled-base.ts';
import { withoutMarks } from './stray-words.ts';
import { textHunks, wordLists } from './word-merge.ts';

/** A file that the compile of the project differs from. */
export interface DifferingFile {
  /** The file's path. */
  file: string;
  /** The first line of the file that differs, from 1. */
  line: number;
  /**
   * Whether changes that are not the file's are why: each word that differs is one that the project
   * changed since the last commit, or the file moved, or a tool changes the text before Write. If
   * not, the project can't hold what the file has.
   */
  isOwn: boolean;
  /**
   * How many lines differ, where they differ only by the backslash before a star or an underscore,
   * which the compile writes its own way. None where anything else differs.
   */
  escapes?: number;
}

/** The compiles that the files are compared with, each as Write's text of each file, by its path. */
export interface ComparedCompiles {
  /** The project at the last commit. */
  committed: ReadonlyMap<string, string>;
  /** The project now, before the changes of the files. */
  before: ReadonlyMap<string, string>;
  /** The project with the changes of the files. */
  after: ReadonlyMap<string, string>;
  /** A file as the tools after Write left it at the last commit, or none where none changed it. */
  piped?: ((file: string) => string | undefined) | undefined;
  /** Whether a tool changes the text before Write, which no compile here runs. */
  hasTools: boolean;
  /** The files that moved to a new path, which the compile can write in the text. */
  moved: ReadonlySet<string>;
  /** Whether the compile writes links. If not, it writes each link as its words. */
  writesLinks: boolean;
  /** Gives a file's text now, or none where it is not there. */
  read: (file: string) => Promise<string | undefined>;
  /** Gives the lines of a file, from 1, that `read` joins to the line before them, in order. */
  joinedLines: (file: string) => Promise<readonly number[]>;
  /** Joins every soft wrap of a file's text, and gives the lines that join, from 1, in order. */
  unwrapped: (file: string, text: string) => { text: string; lines: readonly number[] };
}

/** Two links side by side to one place, and a link, once their addresses are out. */
const SIDE_BY_SIDE = ']()[';
const LINK = /\[(?<words>[^[\]]*)\]\(\)/g;

/**
 * What a text says to a reader: without the labels of its footnotes, the addresses of its links and
 * the empty lines at its end. The compile numbers the labels, and writes the address of an item in
 * its own way. The uncompile asks where it can't tell the item of a link.
 */
function said(text: string, writesLinks: boolean): string {
  const plain = withoutMarks(text, ({ isAddress }) => (isAddress ? ']()' : ''))
    .replaceAll(SIDE_BY_SIDE, '')
    .trimEnd();
  return writesLinks ? plain : plain.replaceAll(LINK, '$<words>');
}

/** The words that go from one text to another, and those that come. */
function changedWords(was: string, now: string): { went: string[]; came: string[] } {
  const hunks = textHunks(was, now);
  return {
    went: wordLists(hunks.map(({ start, end }) => was.slice(start, end))).flat(),
    came: wordLists(hunks.map(({ nowStart, nowEnd }) => now.slice(nowStart, nowEnd))).flat(),
  };
}

/** A word with a letter. A number can change with any item that comes or goes. */
const LETTER = /\p{L}/u;

const hasAll = (words: readonly string[], among: readonly string[]) =>
  words.every((word) => among.includes(word) || !LETTER.test(word));

/** The first line at which two texts differ, from 1. */
function firstLine(one: string, other: string): number {
  const others = other.split('\n');
  const lines = one.split('\n');
  const at = lines.findIndex((line, index) => line !== others[index]);
  return at === -1 ? lines.length : at + 1;
}

/** How many lines of two texts differ, where only the escapes of bold and italics do. */
function escapedAlone(one: string, other: string): number | undefined {
  if (unescapeEmphasis(one) !== unescapeEmphasis(other)) {
    return undefined;
  }
  const others = other.split('\n');
  return one.split('\n').filter((line, at) => line !== others[at]).length;
}

/** The line of a file that a line of its text is, where some of the file's lines join. */
const lineIn = (line: number, joined: readonly number[]) =>
  joined.reduce((at, each) => (each <= at ? at + 1 : at), line);

/**
 * The files that the compile of a project differs from, in the order of the compile. A file that is
 * not there differs from nothing.
 */
export async function differingFiles({
  committed,
  before,
  after,
  piped,
  hasTools,
  moved,
  writesLinks,
  read,
  joinedLines,
  unwrapped,
}: ComparedCompiles): Promise<DifferingFile[]> {
  const found: DifferingFile[] = [];
  for (const [file, text] of after) {
    const held = await read(file);
    const written = committed.get(file) ?? '';
    const tools = piped?.(file);
    const whole = tools === undefined ? text : pipedNow(written, plainFile(tools), text);
    if (held === undefined || plainFile(held) === plainFile(whole)) {
      continue;
    }
    // A soft wrap means the same as the space in its place.
    const [there, ours] = [held, whole].map((each) => unwrapped(file, plainFile(each)));
    const [now, compiled] = [there!, ours!].map((each) => said(each.text, writesLinks));
    if (now === compiled) {
      continue;
    }
    const own = changedWords(said(written, writesLinks), said(before.get(file) ?? '', writesLinks));
    const { went, came } = changedWords(now!, compiled!);
    // Where only the empty lines differ, no change of the project's words is why.
    const isAhead =
      own.went.length + own.came.length > 0 &&
      went.length + came.length > 0 &&
      hasAll(went, own.went) &&
      hasAll(came, own.came);
    const escaped = escapedAlone(now!, compiled!);
    found.push({
      file,
      line: lineIn(lineIn(firstLine(now!, compiled!), there!.lines), await joinedLines(file)),
      isOwn: hasTools || moved.has(file) || isAhead,
      ...(escaped === undefined ? {} : { escapes: escaped }),
    });
  }
  return found;
}
