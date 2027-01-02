/**
 * Made-up projects, each with an edited file whose right answer is known. The file is the compile of the
 * project with the edits in its items. So an ingest of the file gives the items those edits, or leaves
 * an edit out and names it.
 */
import { textsOf } from '../src/markdown/front-holder.ts';
import { plainDocument } from '../src/document/document.ts';
import { readForEditing } from '../src/edit/editable.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { exclude, itemsOf, trash, wrapped } from './ingest-again.ts';
import type { LayoutDesign } from './ingest-again.ts';
import { compiled, fromFolder, ingested, inUse, titledTexts } from './ingested-folder.ts';
import type { Blank, blank } from './ingested-folder.ts';
import { numbers } from './seeded-binders.ts';
import { separated } from './separators-table.ts';

/** The titles of the items, in order. */
const LETTERS = 'ABCDEFG';

/** The file of each project. */
export const FILE = 'a.md';

/** What the layouts write around an item. */
const AROUND: Partial<LayoutDesign>[] = [
  { titles: false },
  { titles: false, prefix: 'Note: ' },
  { titles: false, prefix: 'Part <$n>: ' },
  { titles: false, prefix: '<$n>. ' },
  { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' },
  { titles: true },
];

/** Text that the format writes around the items, with what of it an edit can change. */
interface Marked {
  around: Partial<LayoutDesign>;
  /** What the format writes between two sections, where that is no line break alone. */
  separator?: string;
  /** Each place of that text in the file. */
  marks: RegExp;
  /** The same place with one word of it changed. */
  changed: (mark: string) => string;
  /** Whether each mark is a line of its own, so that it can take other words, or move. */
  isLine: boolean;
}

const MARKED: Marked[] = [
  {
    around: { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' },
    marks: /^:::(?: note)?(?= *$)/gm,
    changed: (mark) => (mark === ':::' ? '::: close' : '::: remark'),
    isLine: true,
  },
  {
    around: { titles: false, prefix: '::: {name="<$title>"}\n\n', suffix: '\n\n:::' },
    marks: /^:::(?: \{.*\})?(?= *$)/gm,
    changed: (mark) => (mark === ':::' ? '::: close' : mark.replace('name=', 'label=')),
    isLine: true,
  },
  {
    around: { titles: false, prefix: 'Read this.\n\n', suffix: '\n\nThe end.' },
    marks: /^(?:Read this|The end)\.(?= *$)/gm,
    changed: (mark) => mark.replace(/this|end/, 'close'),
    isLine: true,
  },
  {
    around: { titles: true, prefix: '::: note\n\n', prefixAfterTitle: true, suffix: '\n\n:::' },
    marks: /^:::(?: note)?(?= *$)/gm,
    changed: (mark) => (mark === ':::' ? '::: close' : '::: remark'),
    isLine: true,
  },
  {
    around: { titles: false, prefix: 'Note: ' },
    marks: /^Note(?=: )/gm,
    changed: () => 'Remark',
    isLine: false,
  },
  {
    around: { titles: true, titlePrefix: 'Part <$n>: ', titleSuffix: ' (draft)' },
    marks: /Part(?= \d+: )|\(draft\)/g,
    changed: (mark) => (mark === 'Part' ? 'Remark' : '(close)'),
    isLine: false,
  },
  {
    around: { titles: false },
    separator: '\n\n* * *\n\n',
    marks: /^\* \* \*(?= *$)/gm,
    changed: () => '- - -',
    isLine: true,
  },
  {
    around: { titles: false },
    separator: '\n\nNext part.\n\n',
    marks: /^Next part\.(?= *$)/gm,
    changed: () => 'Close part.',
    isLine: true,
  },
];

/** Words that stand in no text and no mark. */
const OTHER_WORDS = 'Remark of its own.';

/** Few words, so that two items often have the same. */
const WORDS = ['Yes.', 'No.', 'One two.', 'Red.', 'Blue.', 'Tall tree.', 'Yes.'];

/** Blocks with a form of their own. */
const BLOCKS = [
  '* a\n* b',
  '1. a\n2. b',
  '> Quoted.',
  '```\nx y\n```',
  '| a | b |\n| :----- | :----- |\n| c | d |',
  'Noted[^a].\n\n[^a]: About a.',
];

/** A block that is no plain text, with an edit in a word of its text: in a list item, a note or a cell. */
const wordEdited = (block: string) => block.replace(/\ba\b(?!.*\]:)/, 'a more');

/** How a project holds its text, and what it is made of. */
interface KnownProject {
  around: Partial<LayoutDesign>;
  separator?: string | undefined;
  make: typeof blank;
  /** Whether the items hold text as a person types it, with no space after a paragraph. */
  isTyped: boolean;
  /** How deep the heading of each item is. */
  levels: number[];
}

/** An edited file, with what each item of its project holds before and after a right ingest. */
export interface KnownEdit {
  /** The project, where the compile leaves some items out. */
  project: Blank;
  /** The file, as the compile of the project with the edits writes it. */
  file: string;
  /** The project as the file was last written from it. */
  committed: Blank;
  /** What each item holds now. */
  was: string[];
  /** What each item holds once each edit is in it, where an item that is left out keeps its text. */
  right: string[];
  /** What each item holds once each edit is in it, also in an item that is left out. */
  all: string[];
  /** What each item can hold where some of its edits stay out. */
  partly: string[][];
  /** Whether an item that the compile leaves out has an edit in the file. */
  isOutEdited: boolean;
  /** Whether an edit puts new text above the first block of an item, which can be the end of the one above. */
  isAbove: boolean;
  /** Whether the file has a mark of the format otherwise than the compile writes it. */
  isMarkChanged: boolean;
}

const made = new Map<string, Promise<Blank>>();

/** Gives the items of a project other text. */
async function typeTexts(project: Blank, texts: readonly (readonly string[])[]): Promise<void> {
  const items = await itemsOf(project, FILE);
  await saveProject(await openInMemory(project.dir, project.files), {
    documents: new Map(
      items.map(({ id }, at) => [id, { content: plainDocument(texts[at]!.join('\n\n')) }]),
    ),
  });
}

/** Gives each item of a project its letter as a title, since one whose heading is in its text has none. */
async function nameItems(project: Blank): Promise<void> {
  const ids = (await itemsOf(project, FILE)).map(({ id }) => id);
  const opened = await openInMemory(project.dir, project.files);
  for (const item of flatten(opened.binder).filter(({ id }) => ids.includes(id))) {
    item.title = LETTERS[ids.indexOf(item.id)];
  }
  await saveProject(opened, {});
}

/** A block with a name of its own for its footnote, by its place. */
const withOwnNote = (block: string, at: number, nth: number) =>
  block.replaceAll('[^a]', `[^a${at}${nth}]`);

/** A project with an item for each list of blocks. Those with the same texts are copies of one. */
async function projectOf(
  texts: readonly (readonly string[])[],
  { around, separator, make, isTyped, levels }: KnownProject,
): Promise<Blank> {
  const held = isTyped ? texts.map(() => ['Text.']) : texts;
  const markdown = held.map((blocks, at) => {
    const text = blocks.map((block, nth) => withOwnNote(block, at, nth)).join('\n\n');
    return `${'#'.repeat(levels[at]!)} ${LETTERS[at]}\n\n${text}\n`;
  });
  const key = JSON.stringify([markdown, around, separator, make.name]);
  const making =
    made.get(key) ??
    (async () => {
      const project = await make({ [FILE]: markdown.join('\n') }, titledTexts);
      await ingested(project);
      await wrapped(await openInMemory(project.dir, project.files), around);
      if (separator !== undefined) {
        const opened = await openInMemory(project.dir, project.files);
        await separated(opened, { type: 'Custom', text: separator }, 'all');
      }
      await nameItems(project);
      return project;
    })();
  made.set(key, making);
  const { dir, files } = await making;
  const project = { dir, files: files.copy() };
  if (isTyped) {
    await typeTexts(project, texts);
  }
  return project;
}

/** What each item of a project's file holds, line by line. */
export async function itemLines({ dir, files }: Blank): Promise<string[][]> {
  const model = await readForEditing(await openInMemory(dir, files));
  const items = await itemsOf({ dir, files }, FILE);
  const texts = new Map<string, string[]>();
  for (const { id, title } of items) {
    const lines = (await textsOf(model, id)).flatMap((text) => text.split('\n'));
    texts.set(
      title ?? '',
      lines.map((line) => line.trim()).filter((line) => line !== ''),
    );
  }
  return [...texts].toSorted(([a], [b]) => a.localeCompare(b)).map(([, lines]) => lines);
}

/** What each item of a project's file holds, as its words in one line. */
export const itemTexts = async (project: Blank): Promise<string[]> =>
  (await itemLines(project)).map((lines) => lines.join(' '));

/** Leaves some items out of the compile: excluded, or in the Trash. */
async function leaveOut(project: Blank, out: ReadonlySet<number>, inTrash: boolean): Promise<void> {
  const items = await itemsOf(project, FILE);
  const opened = await openInMemory(project.dir, project.files);
  for (const at of out) {
    const item = flatten(opened.binder).find(({ id }) => id === items[at]!.id)!;
    // An item with others under it would take them to the Trash.
    if (inTrash && item.children.length === 0) {
      trash(item, opened.binder);
    } else {
      exclude(item);
    }
  }
  await saveProject(opened, {});
}

/** The kinds of edit in a crowded file: most are at an end of an item, beside what the format writes. */
const CROWDED = [0, 1, 1, 2, 3, 3, 5, 5];

/** An edit of the blocks of an item. */
interface Edit {
  at: number;
  /** How many blocks it takes out there. */
  goes: number;
  /** What it puts there. */
  came: string[];
}

/** The blocks of an item with an edit in them. */
const edited = (blocks: readonly string[], { at, goes, came }: Edit) =>
  blocks.toSpliced(at, goes, ...came);

/** A block of an item, with the edit that puts it there and the one that takes it out. */
interface EditedBlock {
  text: string;
  cameWith?: number;
  wentWith?: number;
}

/**
 * The blocks of an item with some of its edits, or with none where one of those changes what an edit
 * that is out put there.
 *
 * @param isIn - Whether an edit is in, by its place.
 */
function withSome(
  blocks: readonly string[],
  edits: readonly Edit[],
  isIn: (edit: number) => boolean,
): string[] {
  let all: EditedBlock[] = blocks.map((text) => ({ text }));
  for (const [nth, { at, goes, came }] of edits.entries()) {
    const there = all.filter(({ wentWith }) => wentWith === undefined);
    const gone = there.slice(at, at + goes);
    if (isIn(nth) && gone.some(({ cameWith }) => cameWith !== undefined && !isIn(cameWith))) {
      return [...blocks];
    }
    const below = there[at + goes];
    const place = below === undefined ? all.length : all.indexOf(below);
    all = all
      .toSpliced(place, 0, ...came.map((text) => ({ text, cameWith: nth })))
      .map((block) => (gone.includes(block) ? { ...block, wentWith: nth } : block));
  }
  return all.flatMap(({ text, cameWith, wentWith }) =>
    (cameWith === undefined || isIn(cameWith)) && (wentWith === undefined || !isIn(wentWith))
      ? [text]
      : [],
  );
}

/**
 * A file with one mark of the format changed, in the place of other words, or moved past the line below it.
 *
 * @param isCrowded - Whether it is a mark of the lower half, which can also go on one line with the text below.
 */
function withMarkChanged(
  file: string,
  { marks, changed, isLine }: Marked,
  count: (below: number) => number,
  isCrowded: boolean,
): string {
  const all = [...file.matchAll(marks)];
  const found = isCrowded ? all.slice(Math.floor(all.length / 2)) : all;
  const mark = found[count(found.length)];
  if (mark === undefined) {
    return file;
  }
  const [words] = mark;
  const [above, below] = [file.slice(0, mark.index), file.slice(mark.index + words.length)];
  const kind = isLine ? count(isCrowded ? 6 : 4) : 0;
  const joined = kind > 3 ? /^ *\n\n(?=\p{L})/u.exec(below) : null;
  if (joined !== null) {
    return `${above}${changed(words)} ${below.slice(joined[0].length)}`;
  }
  const next =
    kind === 3
      ? /^(?<gap> *\n\n)(?<line>(?!\[\^)[^\n]+)(?= *(?:\n|$))/.exec(below)?.groups
      : undefined;
  if (next !== undefined) {
    const moved = `${next['line']}${next['gap']}${words}`;
    return above + moved + below.slice(next['gap']!.length + next['line']!.length);
  }
  return above + (kind === 2 ? OTHER_WORDS : changed(words)) + below;
}

/**
 * A project and an edited file of it, by a seed.
 *
 * @param changesMark - Whether the file also has a mark of the format changed, which is text of no item. A
 *   crowded one has more edits above that mark, each beside another, and can have a second mark changed.
 */
export async function knownEdit(
  seed: number,
  changesMark: boolean | 'crowded' = false,
): Promise<KnownEdit> {
  const isCrowded = changesMark === 'crowded';
  // Seeds side by side start alike, so each starts far from the next.
  const count = numbers(1 + seed * 7919);
  const pick = <T>(from: readonly T[]): T => from[count(from.length)]!;
  const isOneIn = (many: number) => count(many) === 0;
  const marked = changesMark === false ? undefined : pick(MARKED);
  const how: KnownProject = {
    around: marked?.around ?? pick(AROUND),
    separator: marked?.separator,
    make: pick([fromFolder, fromFolder, inUse]),
    isTyped: isOneIn(2),
    levels: [1, 1, 1, 1],
  };
  const anyBlock = () => (!how.isTyped && isOneIn(5) ? pick(BLOCKS) : pick(WORDS));
  const was = Array.from({ length: isCrowded ? 3 + count(2) : 2 + count(3) }, () =>
    Array.from({ length: 1 + count(3) }, anyBlock),
  );
  if (isOneIn(3)) {
    how.levels = how.levels.map((level, at) => (at === 0 ? level : 1 + count(2)));
  }
  const out = new Set(isOneIn(3) ? [] : [count(was.length)]);
  const [wasOut, inTrash] = [isOneIn(3), isOneIn(4)];
  const edits: Edit[][] = was.map(() => []);
  const now = was.map((blocks) => [...blocks]);
  let isAbove = false;
  for (let left = (isCrowded ? 2 : 1) + count(2); left > 0; left -= 1) {
    const item = count(was.length);
    const blocks = now[item]!;
    const place = count(blocks.length);
    if (wasOut && out.has(item)) {
      continue;
    }
    const kind = isCrowded ? pick(CROWDED) : count(6);
    const at = isCrowded && (kind === 1 || kind === 3) ? blocks.length - 1 : place;
    const block = blocks[at]!;
    // A swap is the one edit of its item, so that what the item can hold stays plain.
    if (edits[item]!.some(({ goes }) => goes > 1) || (kind === 4 && edits[item]!.length > 0)) {
      continue;
    }
    isAbove ||= kind === 5;
    const edit: Edit =
      kind === 4
        ? { at, goes: 2, came: blocks.slice(at, at + 2).toReversed() }
        : kind === 5
          ? { at: 0, goes: 0, came: [`New ${pick(WORDS)}`] }
          : kind === 0
            ? { at, goes: 1, came: [WORDS.includes(block) ? `${block} More.` : wordEdited(block)] }
            : kind === 1
              ? { at: at + 1, goes: 0, came: [`New ${pick(WORDS)}`] }
              : kind === 2
                ? { at, goes: 1, came: ['Other.'] }
                : { at, goes: 1, came: blocks.length > 1 ? [] : ['All new.'] };
    edits[item]!.push(edit);
    now[item] = edited(blocks, edit);
  }
  const project = await projectOf(was, how);
  const wrote = await projectOf(now, how);
  const [before, after] = [await itemTexts(project), await itemTexts(wrote)];
  // What the items hold with each choice of their edits, as the bits of a number.
  const most = Math.max(...edits.map(({ length }) => length));
  const some = await Promise.all(
    Array.from({ length: 2 ** most }, async (_, choice) =>
      itemTexts(
        await projectOf(
          was.map((blocks, at) =>
            withSome(blocks, edits[at]!, (edit) => Math.floor(choice / 2 ** edit) % 2 === 1),
          ),
          how,
        ),
      ),
    ),
  );
  if (wasOut) {
    await leaveOut(wrote, out, false);
  }
  const written = (await compiled(wrote))[FILE]!;
  const once = marked === undefined ? written : withMarkChanged(written, marked, count, isCrowded);
  const file =
    marked !== undefined && isCrowded && isOneIn(3)
      ? withMarkChanged(once, marked, count, isCrowded)
      : once;
  const committed = { dir: project.dir, files: project.files.copy() };
  if (wasOut) {
    await leaveOut(committed, out, false);
  }
  await leaveOut(project, out, inTrash);
  return {
    project,
    committed,
    file,
    was: before,
    right: after.map((text, at) => (out.has(at) ? before[at]! : text)),
    all: after,
    partly: before.map((_, at) => some.map((texts) => texts[at]!)),
    isOutEdited: [...out].some((at) => edits[at]!.length > 0),
    isAbove,
    isMarkChanged: file !== written,
  };
}
