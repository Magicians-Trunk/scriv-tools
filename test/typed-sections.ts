/** Projects whose items hold text as a person types it, for tests of the line breaks between sections. */
import { plainDocument } from '../src/document/document.ts';
import { flatten, openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { exclude, itemsOf, taken, wrapped } from './ingest-again.ts';
import type { LayoutDesign, Leaves } from './ingest-again.ts';
import { compiled, fromFolder, inUse, titledTexts } from './ingested-folder.ts';
import type { Blank, blank } from './ingested-folder.ts';

const FILE = 'a.md';

/** What the compile has between two items of text that a person typed, and what makes such a project. */
export const TYPED_GAPS = [
  { gap: 'a single return', make: fromFolder, between: '  \n' },
  { gap: 'an empty line', make: inUse, between: '\n\n' },
];

/** A project whose items hold these texts, with no space after a paragraph and no title in the file. */
export async function typed(
  texts: readonly string[],
  around: Partial<LayoutDesign> = {},
  make: typeof blank = fromFolder,
): Promise<Blank> {
  const file = texts.map((_, at) => `# ${'ABCDEFG'[at]}\n\nText.\n`).join('\n');
  const project = await taken({ [FILE]: file }, titledTexts, make);
  await wrapped(await openInMemory(project.dir, project.files), { titles: false, ...around });
  const items = await itemsOf(project, FILE);
  const documents = new Map(
    items.map(({ id }, at) => [id, { content: plainDocument(texts[at]!) }] as const),
  );
  await saveProject(await openInMemory(project.dir, project.files), { documents });
  return project;
}

/** Takes the items at some places out of the compile, and gives the file that it writes then. */
export async function without(
  project: Blank,
  places: readonly number[],
  leave: Leaves = exclude,
): Promise<string> {
  const items = await itemsOf(project, FILE);
  const opened = await openInMemory(project.dir, project.files);
  for (const at of places) {
    leave(
      flatten(opened.binder).find(({ id }) => id === items[at]!.id)!,
      opened.binder,
    );
  }
  await saveProject(opened, {});
  return (await compiled(project))[FILE]!;
}
