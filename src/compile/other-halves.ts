/**
 * The changes that stay out since their words moved to or from a place that stays out. A change set
 * brings a change back in parts: an item's title, its text, its synopsis, its notes, a new
 * document, a new file, a file that went, and the metadata. Where one part stays out, for any
 * reason, each part of any file that holds the other half of its move stays out too. With one half
 * alone, the project would lose the words, or hold them twice.
 */
import type { ChangeSet, UncompiledChange, UnsureMove } from './change-set.ts';
import { ownerOf } from './compiled-changes.ts';
import type { CompiledPart } from './compiled-changes.ts';
import { isRefused } from './moved-notes.ts';
import { movesBetween, movingOf, phrasesOf } from './moved-words.ts';
import type { Moving } from './moved-words.ts';
import type { NoMapBack } from './no-map-back.ts';
import { strayWords } from './stray-words.ts';
import type { PlainTexts, StrayWords, WordsMoving } from './stray-words.ts';

/** The parts of a change set that stay out of the project, by their keys, each with why. */
export type HeldParts = ReadonlyMap<string, NoMapBack[]>;

/** The key of a part of an item. A footnote is a part of its item's text. */
export const itemKey = (kind: CompiledPart['kind'], item: string) =>
  `${kind === 'footnote' ? 'text' : kind} ${item}`;

/** The key of the new document that a change makes, by the place of the change in the file now. */
export const documentKey = (file: string, start: number) => `document ${start} ${file}`;

/** The key of the sections that went whole from a file. */
export const sectionKey = (file: string) => `section ${file}`;

/** The key of a new file, or of a file that went. */
export const fileKey = (file: string) => `file ${file}`;

/** The key of the project's metadata. */
export const METADATA_KEY = 'metadata';

/** What stays out, or goes in, with the file that it is in. */
interface Words extends Moving {
  file: string;
  /** Set on a file that went, and on a new file that the person says is no such file. */
  whole?: 'gone' | 'fresh';
  /** The item that keeps all of its text, where the person leaves its tie. */
  kept?: string;
}

/** A part that goes into the project, with its keys. */
export interface Part extends Words {
  keys: string[];
  /** The item that it is a part of, if it is one. */
  item?: string;
  /** The place in the change set's `documents` of the new document that it is, if it is one. */
  document?: number;
  /** The item that the new document takes text from. */
  takesFrom?: string;
  /** Whether it goes in only once the person picks a fix. */
  waits?: boolean;
}

/** The texts of a compiled file. */
export interface FileSides {
  /** Its text at the last commit. */
  was: string;
  /** Its text now, without the changes that a tool's words keep out. */
  now: string;
  /** Its text now, with those changes. */
  whole: string;
}

/** The changes of the files that the project has already, and that no commit has. */
export interface TakenBefore {
  /** The text at the last commit of each compiled file, by its path then. */
  written: ReadonlyMap<string, string>;
  /** What each of those changes moved, with its item. */
  parts: Part[];
}

/** What the parts of a change set are read from. */
export interface PartTexts {
  /** The texts of each compiled file that is there, by its path now. */
  files: ReadonlyMap<string, FileSides>;
  /** The text at the last commit of each compiled file, by its path then. */
  written: ReadonlyMap<string, string>;
  /** The text of each new file, by its path. */
  came: ReadonlyMap<string, string>;
  /** What the project took in before this run, where no commit has it. None where it took nothing. */
  before?: TakenBefore | undefined;
  /** The whole text of each file whose changes the caller keeps out, by its path. */
  leftTexts: ReadonlyMap<string, string>;
  /** The new files that stay out for a reason that the change set doesn't hold. */
  leftFiles: ReadonlySet<string>;
  /** The new files that the person says are none of the files that went. */
  freshFiles: ReadonlySet<string>;
  /** The items whose tie the person leaves. */
  leftTies: ReadonlySet<string>;
  /** The pairs of paragraphs that the person says are two changes. */
  twoChanges: readonly UnsureMove[];
  /** The texts without the labels of their footnotes and their addresses. */
  plain: PlainTexts;
}

/** Whether a change renames its item or replaces it, as the person picks. */
const isTie = ({ noMapBack = [] }: UncompiledChange) =>
  noMapBack.some((each) => each.reason === 'renamed-or-new' && each.tie !== undefined);

/** The item of a tie that the person leaves, where a change is a part of one. */
function leftTie(change: UncompiledChange, { leftTies }: PartTexts): string | undefined {
  const item = ownerOf(change.part);
  return isTie(change) && item !== undefined && leftTies.has(item) ? item : undefined;
}

/** The key of the part that a change of a file goes into. */
function keyOf(
  file: string,
  { part, document, now, section }: UncompiledChange,
): string | undefined {
  if (section !== undefined) {
    return sectionKey(file);
  }
  if (document !== undefined) {
    return now && documentKey(file, now.start);
  }
  return part.kind === 'metadata' ? METADATA_KEY : itemKey(part.kind, ownerOf(part)!);
}

/** The parts of the change set that go in, and the words of all that stays out. */
interface Sides {
  parts: Part[];
  out: Words[];
  /** The words of the changes that a tool's words keep out, with each other change of a file. */
  left: Words[];
}

/** What no change takes out or puts in. */
const NOTHING: Moving = { went: [], came: [], wentWords: [], cameWords: [] };

/**
 * The words that the project would lose, or hold twice, with the parts that go in and without
 * those that stay out.
 */
export const strayIn = (
  { files, written, came, leftTexts, plain }: PartTexts,
  parts: readonly WordsMoving[],
  out: readonly WordsMoving[],
): StrayWords =>
  strayWords(
    {
      was: plain.words(written.values()),
      now: plain.words([
        ...[...files].map(([file, { whole }]) => leftTexts.get(file) ?? whole),
        ...came.values(),
      ]),
    },
    parts,
    out,
  );

/** What the part of a change belongs to: a new document, or an item, whose rename may wait. */
function ownerIn({ documents }: ChangeSet, change: UncompiledChange): Partial<Part> {
  const { document, part } = change;
  if (document !== undefined) {
    const { takesFrom } = documents[document]!;
    return { document, ...(takesFrom === undefined ? {} : { takesFrom }) };
  }
  const item = ownerOf(part);
  return { ...(item === undefined ? {} : { item }), ...(isTie(change) ? { waits: true } : {}) };
}

/** The parts of the changes to the compiled files. */
function changedParts(set: ChangeSet, texts: PartTexts): Sides {
  const parts = new Map<string, Part>();
  const out: Words[] = [];
  const left: Words[] = [];
  for (const { file, changes } of set.files) {
    const { was, now, whole } = texts.files.get(file)!;
    for (const change of changes) {
      const tie = leftTie(change, texts);
      if (change.noMapBack?.some(({ reason }) => reason.startsWith('tool-words'))) {
        left.push({ file, ...movingOf(change, was, whole, texts.plain) });
      } else if (tie !== undefined || isRefused(change.noMapBack)) {
        const kept = tie === undefined ? {} : { kept: tie };
        out.push({ file, ...kept, ...movingOf(change, was, now, texts.plain) });
      } else if (change.noMapBack === undefined || isTie(change)) {
        const key = keyOf(file, change);
        const name = change.document === undefined ? key! : `${change.document}`;
        const part: Part = parts.get(name) ?? {
          file,
          ...ownerIn(set, change),
          keys: [],
          ...NOTHING,
        };
        const moving = movingOf(change, was, now, texts.plain);
        parts.set(name, {
          ...part,
          keys: [...part.keys, ...(key === undefined ? [] : [key])],
          went: [...part.went, ...moving.went],
          came: [...part.came, ...moving.came],
          wentWords: [...part.wentWords, ...moving.wentWords],
          cameWords: [...part.cameWords, ...moving.cameWords],
        });
      }
    }
  }
  return { parts: [...parts.values()], out, left };
}

/** Puts the new files, and the files that went, on their sides. */
function withFiles(sides: Sides, set: ChangeSet, texts: PartTexts): void {
  const put = (words: Words, isOut: boolean) =>
    isOut ? sides.out.push(words) : sides.parts.push({ ...words, keys: [fileKey(words.file)] });
  for (const [file, text] of texts.came) {
    const listed = set.newFiles.find((each) => each.file === file);
    const isIn = listed && !listed.noMapBack && !listed.unsureLinks && !texts.leftFiles.has(file);
    const cameWords = texts.plain.words([text]);
    const words: Words = { file, ...NOTHING, came: phrasesOf(text), cameWords };
    put(texts.freshFiles.has(file) ? { ...words, whole: 'fresh' } : words, !isIn);
  }
  for (const { file, noMapBack } of set.gone) {
    const text = texts.written.get(file)!;
    const wentWords = texts.plain.words([text]);
    const words: Words = { file, ...NOTHING, went: phrasesOf(text), wentWords, whole: 'gone' };
    put(words, noMapBack !== undefined);
  }
}

/** The parts of a change set that go in, with those of whole files, and the words of the rest. */
export function sidesOf(set: ChangeSet, texts: PartTexts): Sides {
  const sides = changedParts(set, texts);
  withFiles(sides, set, texts);
  for (const [file, text] of texts.leftTexts) {
    const { now } = texts.files.get(file)!;
    const [was, is] = [now, text].map(({ length }) => ({ start: 0, end: length }));
    sides.out.push({ file, ...movingOf({ was: was!, now: is! }, now, text, texts.plain) });
  }
  return sides;
}

/** Whether one is a file that went, and the other a new file that the person says is not it. */
const areApart = (one: Words, other: Words) =>
  [one, other].some(({ whole }) => whole === 'fresh') &&
  [one, other].some(({ whole }) => whole === 'gone');

/** Whether the person said of a pair of phrases that they are two changes. */
const isTwo = (pair: UnsureMove, twoChanges: readonly UnsureMove[]) =>
  twoChanges.some(
    ({ file, was, now }) => file === pair.file && was.includes(pair.was) && now.includes(pair.now),
  );

/** Why a part stays out beside another, and the pairs that the person can say more of, or nothing. */
function goesWith(
  part: Part,
  other: Words,
  twoChanges: readonly UnsureMove[],
  { lost, twice }: StrayWords,
): { why: NoMapBack[]; pairs: UnsureMove[] } | undefined {
  if (areApart(part, other)) {
    return undefined;
  }
  if (part.takesFrom !== undefined && part.takesFrom === other.kept) {
    return { why: [{ reason: 'words-half' }], pairs: [] };
  }
  const ways = [
    { from: part.went, to: other.came, file: other.file, stray: lost },
    { from: other.went, to: part.came, file: part.file, stray: twice },
  ];
  const found = ways.flatMap(({ from, to, file, stray }) =>
    movesBetween(from, to, stray).map(({ isSure, ...pair }) => ({
      isSure,
      pair: { file, ...pair },
    })),
  );
  if (found.some(({ isSure }) => isSure)) {
    return { why: [{ reason: 'words-half' }], pairs: [] };
  }
  const pairs = found.map(({ pair }) => pair).filter((pair) => !isTwo(pair, twoChanges));
  const why = pairs.map(({ was, now }) => ({ reason: 'maybe-moved' as const, was, now }));
  return pairs.length === 0 ? undefined : { why, pairs };
}

/** The parts to hold out of the project, and the pairs that may be one move. */
export interface Halves {
  held: Map<string, NoMapBack[]>;
  unsure: UnsureMove[];
}

/**
 * The parts that go into the project, though they hold the other half of a move whose one half
 * stays out, and so on for the halves of those.
 *
 * @param set - The change set.
 * @param texts - The files that it is made from.
 * @returns The keys of those parts, each with why, for a run of the uncompile that holds them. None
 *   where each move is whole.
 */
export function halvesIn(set: ChangeSet, texts: PartTexts): Halves {
  const { parts, out, left } = sidesOf(set, texts);
  const halves: Halves = { held: new Map(), unsure: [] };
  const apart = [...out, ...left];
  if (apart.length === 0) {
    return halves;
  }
  const stray = strayIn(texts, parts, apart);
  const taken = new Set<Part>();
  // The changes of a file beside a tool's words are apart from them already.
  const reach = [
    ...out.map((words) => ({ words, among: parts })),
    ...left.map((words) => ({
      words,
      among: parts.filter(({ keys }) => keys[0]?.startsWith('file ')),
    })),
  ];
  // The loop takes in each part that a pass adds, so the halves of a half stay out too.
  for (const { words, among } of reach) {
    for (const part of among) {
      const found = taken.has(part) ? undefined : goesWith(part, words, texts.twoChanges, stray);
      if (found !== undefined) {
        taken.add(part);
        reach.push({ words: part, among: parts });
        halves.unsure.push(...found.pairs);
        for (const key of part.keys) {
          halves.held.set(key, found.why);
        }
      }
    }
  }
  return halves;
}
