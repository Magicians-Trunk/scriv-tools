/** What a random file does in an ingest, a second ingest, and a third after one word changed. */
import { filesAsWritten } from '../src/compile/files-as-written.ts';
import { plainText } from '../src/compare/text-compare.ts';
import { EditError, readParagraphs } from '../src/edit/edit-pieces.ts';
import { flatten } from '../src/project/project.ts';
import { blank, compiled, FIELD, ingested, modelOf, put, titledTexts } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { listItems, misnumbered } from './list-items.ts';
import { changedMarkdown, randomMarkdown, wordCounts } from './random-markdown.ts';
import type { CHANGES } from './random-markdown.ts';

/** What went wrong with a file: which check, and what the project gives. */
interface RandomFault {
  check: 'first' | 'second' | 'change' | 'lines' | 'settled' | 'numbers';
  gives: unknown;
}

/** A random file in a project of its own, after two ingests. */
export interface RandomTaken {
  seed: number;
  /** Whether the layout of texts writes their titles as headings. */
  titled: boolean;
  text: string;
  project: Blank;
  /** The file as the project compiled it after the first ingest. */
  first: string;
  /** What went wrong in the two. */
  faults: RandomFault[];
}

/** What a third ingest came to, after a change of the file. */
export interface RandomChanged {
  faults: RandomFault[];
  /** Whether the changed words came back to the project, or the result named them and left them out. */
  outcome: 'back' | 'named' | undefined;
}

const FILE = 'a.md';

/** The compiled file with its placeholders as the project has them, so that a broken one shows. */
const asWritten = async (project: Blank) =>
  (await filesAsWritten(await modelOf(project, 'GitHub'), FIELD)).get(FILE)!;

/** The words of one text that another lacks, or holds another number of times. */
function differing(one: string, other: string): string[] {
  const [had, has] = [wordCounts(one), wordCounts(other)];
  return [...new Set([...had.keys(), ...has.keys()])].filter(
    (word) => had.get(word) !== has.get(word),
  );
}

/** The words outside the footnotes, which the compile writes at the end, in the order of the text. */
const inOrder = (text: string) => [
  ...wordCounts(text.replaceAll(/^\[\^[^\]]+\]:.*$/gm, '')).keys(),
];

/** The first word that stands elsewhere in one text than in another, if any. */
function outOfOrder(one: string, other: string): string[] {
  const now = inOrder(other);
  return inOrder(one)
    .filter((word, at) => now[at] !== word)
    .slice(0, 1);
}

/** The start of a footnote that the compile can have written after a text, with its name. */
const NOTE = /\n+(?=\[\^(cf\d+)\]: )/g;

/** A text up to the footnotes that the compile wrote after it, which are those not in its file. */
function withoutNotes(text: string, file: string): string {
  const own = [...text.matchAll(NOTE)].find(([, name]) => !file.includes(`[^${name}]: `));
  return text.slice(0, own?.index);
}

/** The two empty lines that the compile writes between a text and its footnotes. */
const BEFORE_NOTES = /(?<!\n)\n{3}(?=\[\^cf\d+\]: )/g;

/**
 * The most empty lines after each line of a text that has words, by the line. The two that the
 * compile writes before its footnotes count as one.
 */
function emptyAfter(text: string): Map<string, number> {
  const most = new Map<string, number>();
  const joined = text.trimEnd().replaceAll(BEFORE_NOTES, '\n\n');
  for (const line of joined.split(/\n(?=[^\n])/)) {
    const words = line.trimEnd();
    most.set(words, Math.max(most.get(words) ?? 0, line.length - words.length));
  }
  return most;
}

/** The lines of a text that have more empty lines after them than they have in any of the others. */
function extraLines(text: string, others: string[]): string[] {
  const known = others.map(emptyAfter);
  return [...emptyAfter(text)].flatMap(([line, count]) =>
    count > Math.max(1, ...known.map((each) => each.get(line) ?? 0)) ? [line] : [],
  );
}

/**
 * A compiled text with one empty line where an item ends in the spacing of its last paragraph, and
 * the compile sets the next item apart with one more. An item that ends in an empty paragraph keeps
 * each of its empty lines.
 */
async function withItemsJoined(project: Blank, text: string): Promise<string> {
  const model = await modelOf(project, 'GitHub');
  let joined = text;
  let endsInWords = false;
  for (const { id, title } of flatten(model.project.binder)) {
    const paragraphs = readParagraphs(model.project, await model.documents.promises.text(id));
    const words = paragraphs.map((paragraph) => plainText(paragraph.text));
    if (endsInWords) {
      for (const start of new Set([title, words[0] ?? title])) {
        joined = joined.replace(`\n\n\n# ${start}\n`, `\n\n# ${start}\n`);
      }
    }
    endsInWords =
      words.length > 0 && words.at(-1)!.trimEnd() === words.at(-1) && words.at(-1) !== '';
  }
  return joined;
}

/** The file as the first ingest of a new project compiles it, or none where that takes no such file. */
async function takenFirst(text: string, titled: boolean): Promise<string[]> {
  const project = await blank({ [FILE]: text }, titled ? titledTexts : undefined);
  try {
    await ingested(project);
  } catch (error) {
    if (error instanceof EditError) {
      return [];
    }
    throw error;
  }
  return [withoutNotes((await compiled(project))[FILE]!, text)];
}

/**
 * Takes a random file in twice, in a new project. The second ingest is to change nothing.
 *
 * @param seed - The file's seed.
 * @param titled - Whether the layout of texts writes their titles as headings.
 */
export async function takenTwice(seed: number, titled: boolean): Promise<RandomTaken> {
  const text = randomMarkdown(seed);
  const project = await blank({ [FILE]: text }, titled ? titledTexts : undefined);
  const faults: RandomFault[] = [];
  await ingested(project);
  const first = (await compiled(project))[FILE]!;
  const held = await asWritten(project);
  if (differing(text, held).length > 0) {
    faults.push({ check: 'first', gives: [differing(text, held), held] });
  }
  const wrong = misnumbered(await listItems(project));
  if (wrong.length > 0) {
    faults.push({ check: 'numbers', gives: wrong });
  }
  const { newItems, changedItems, leftOut, standing } = (await ingested(project)).result;
  const lines = [...leftOut, ...standing];
  const second = (await compiled(project))[FILE]!;
  if (newItems > 0 || changedItems > 0 || lines.length > 0 || second !== first) {
    faults.push({ check: 'second', gives: [newItems, changedItems, lines, first, second] });
  }
  return { seed, titled, text, project, first, faults };
}

/**
 * Changes the file of a project, and takes it in again, in a copy of the project.
 *
 * @param taken - The file and its project, which stay as they are.
 * @param kind - The change that the file gets.
 */
export async function changedAgain(
  { seed, titled, text, project: settled, first }: RandomTaken,
  kind: (typeof CHANGES)[number],
): Promise<RandomChanged> {
  const project = { ...settled, files: settled.files.copy() };
  const changed = changedMarkdown(text, kind, seed);
  await put(project, { [FILE]: changed });
  const { leftOut } = (await ingested(project)).result;
  const after = (await compiled(project))[FILE]!;
  const held = await asWritten(project);
  const wrong = misnumbered(await listItems(project));
  if (wrong.length > 0) {
    return { faults: [{ check: 'numbers', gives: [changed, wrong] }], outcome: undefined };
  }
  const lost = [...differing(changed, held), ...outOfOrder(changed, held)];
  const isNamed = leftOut.length > 0;
  if (lost.length > 0) {
    return isNamed && after === first
      ? { faults: [], outcome: 'named' }
      : {
          faults: [{ check: 'change', gives: [changed, lost, leftOut, first, after] }],
          outcome: undefined,
        };
  }
  const faults: RandomFault[] = [];
  const known = [withoutNotes(first, text)];
  const body = await withItemsJoined(project, withoutNotes(after, changed));
  let extra = extraLines(body, known);
  if (extra.length > 0) {
    // A new project can have the same lines, and is slow to make, so only a fault asks for one.
    extra = extraLines(body, [...known, ...(await takenFirst(changed, titled))]);
  }
  if (extra.length > 0) {
    faults.push({ check: 'lines', gives: [extra, first, changed, after] });
  }
  if (!isNamed) {
    const last = (await ingested(project)).result;
    if (last.changedItems > 0 || last.leftOut.length > 0) {
      faults.push({ check: 'settled', gives: [changed, after, last.leftOut] });
    }
  }
  return { faults, outcome: 'back' };
}
