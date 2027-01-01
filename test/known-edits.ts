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
import { blank, compiled, fromFolder, ingested, titledTexts } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';
import { numbers } from './seeded-binders.ts';

/** The file of each project. */
export const FILE = 'a.md';

/** What the layouts write around an item. */
const AROUND: Partial<LayoutDesign>[] = [
  { titles: false },
  { titles: false, prefix: 'Note: ' },
  { titles: false, prefix: '::: note\n\n', suffix: '\n\n:::' },
  { titles: true },
];

/** Few words, so that two items often have the same. */
const WORDS = ['Yes.', 'No.', 'One two.', 'Red.', 'Blue.', 'Tall tree.', 'Yes.'];

/** Blocks with a form of their own. */
const BLOCKS = [
  '* a\n* b',
  '1. a\n2. b',
  '> Quoted.',
  '```\nx y\n```',
  '| a | b |\n| :----- | :----- |\n| c | d |',
];

/** How a project holds its text, and what it is made of. */
interface KnownProject {
  around: Partial<LayoutDesign>;
  make: typeof blank;
  /** Whether the items hold text as a person types it, with no space after a paragraph. */
  isTyped: boolean;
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

/** A project with an item for each list of blocks. Those with the same texts are copies of one. */
async function projectOf(
  texts: readonly (readonly string[])[],
  { around, make, isTyped }: KnownProject,
): Promise<Blank> {
  const held = isTyped ? texts.map(() => ['Text.']) : texts;
  const markdown = held.map((blocks, at) => `# ${'ABCDEFG'[at]}\n\n${blocks.join('\n\n')}\n`);
  const key = JSON.stringify([markdown, around, make.name]);
  const making =
    made.get(key) ??
    (async () => {
      const project = await make({ [FILE]: markdown.join('\n') }, titledTexts);
      await ingested(project);
      await wrapped(await openInMemory(project.dir, project.files), around);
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

/** What each item of a project's file holds, as its words line by line. */
export async function itemTexts({ dir, files }: Blank): Promise<string[]> {
  const model = await readForEditing(await openInMemory(dir, files));
  const items = await itemsOf({ dir, files }, FILE);
  const texts = new Map<string, string>();
  for (const { id, title } of items) {
    const lines = (await textsOf(model, id)).flatMap((text) => text.split('\n'));
    const words = lines.map((line) => line.trim()).filter((line) => line !== '');
    texts.set(title ?? '', words.join(' '));
  }
  return [...texts].toSorted(([a], [b]) => a.localeCompare(b)).map(([, text]) => text);
}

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

/** The blocks of an item with all of its edits but one. */
function withoutOne(blocks: readonly string[], edits: readonly Edit[], left: number): string[] {
  const out = edits[left];
  return edits
    .filter((edit) => edit !== out)
    .reduce(
      (all, edit, index) => {
        const isPast = out !== undefined && index >= left && edit.at > out.at;
        return edited(all, {
          ...edit,
          at: isPast ? edit.at + out.goes - out.came.length : edit.at,
        });
      },
      [...blocks],
    );
}

/** A project and an edited file of it, by a seed. */
export async function knownEdit(seed: number): Promise<KnownEdit> {
  // Seeds side by side start alike, so each starts far from the next.
  const count = numbers(1 + seed * 7919);
  const pick = <T>(from: readonly T[]): T => from[count(from.length)]!;
  const isOneIn = (many: number) => count(many) === 0;
  const how: KnownProject = {
    around: pick(AROUND),
    make: pick([fromFolder, fromFolder, blank]),
    isTyped: isOneIn(2),
  };
  const block = () => (!how.isTyped && isOneIn(5) ? pick(BLOCKS) : pick(WORDS));
  const was = Array.from({ length: 2 + count(3) }, () =>
    Array.from({ length: 1 + count(3) }, block),
  );
  const out = new Set(isOneIn(3) ? [] : [count(was.length)]);
  const [wasOut, inTrash] = [isOneIn(3), isOneIn(4)];
  const edits: Edit[][] = was.map(() => []);
  const now = was.map((blocks) => [...blocks]);
  for (let left = 1 + count(2); left > 0; left -= 1) {
    const item = count(was.length);
    const blocks = now[item]!;
    const at = count(blocks.length);
    if (wasOut && out.has(item)) {
      continue;
    }
    const isText = WORDS.includes(blocks[at]!);
    const kind = count(4);
    const edit: Edit =
      kind === 0
        ? { at, goes: 1, came: [isText ? `${blocks[at]} More.` : 'In its place.'] }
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
  // The items whose edits are all in but the one, for each edit.
  const some = await Promise.all(
    [0, 1].map(async (left) =>
      itemTexts(
        await projectOf(
          was.map((blocks, at) => withoutOne(blocks, edits[at]!, left)),
          how,
        ),
      ),
    ),
  );
  if (wasOut) {
    await leaveOut(wrote, out, false);
  }
  const file = (await compiled(wrote))[FILE]!;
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
    partly: before.map((text, at) => [text, after[at]!, ...some.map((texts) => texts[at]!)]),
    isOutEdited: [...out].some((at) => edits[at]!.length > 0),
  };
}
