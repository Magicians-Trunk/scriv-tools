import { expect, it } from 'vite-plus/test';
import { again, itemsOf, SECTIONS, taken, trash, wrapped } from '../../test/ingest-again.ts';
import { compiled, FIELD, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { typed, TYPED_GAPS, without } from '../../test/typed-sections.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';

const FILE = 'a.md';

/** Moves every item of the file to the Trash, and gives their names as a line says them. */
async function trashAll(project: Blank): Promise<string[]> {
  const count = (await itemsOf(project, FILE)).length;
  for (let at = 0; at < count; at += 1) {
    await without(project, [0], trash);
  }
  return (await itemsOf(project, FILE)).map(({ id, title }) => `"${title ?? ''}" [${id}]`);
}

/** The line of a file whose items are in the Trash. */
const lineOf = (names: readonly string[]) =>
  names.length === 1
    ? `a.md: it holds the text of ${names[0]}, which is in the Trash. So the ingest does not add that text again. To take the file in, move the item out of the Trash.`
    : `a.md: it holds the text of ${names.join(' and ')}, which are in the Trash. So the ingest does not add that text again. To take the file in, move the items out of the Trash.`;

const NOTHING = { newItems: 0, changedItems: 0, files: {} };

it.each([
  ['one item', '# A\n\nFirst.\n', titledTexts],
  ['two items', SECTIONS, titledTexts],
  ['items with no title', SECTIONS, undefined],
])(
  'adds no text again of a file whose items are all in the Trash: %s',
  async (_, file, layouts) => {
    const project = await taken({ [FILE]: file }, layouts);
    const names = await trashAll(project);
    const expected = { ...NOTHING, leftOut: [], standing: [lineOf(names)] };
    expect(await again(project)).toMatchObject(expected);
    expect(await again(project)).toMatchObject(expected);
    expect(await itemsOf(project, FILE)).toHaveLength(names.length);
  },
);

it('names the words that such a file has otherwise, and the words that it lacks', async () => {
  const project = await taken({ [FILE]: SECTIONS }, titledTexts);
  const names = await trashAll(project);
  const edit = SECTIONS.replace('Second words.', 'Other words.');
  for (const _ of [1, 2]) {
    expect(await again(project, { [FILE]: edit })).toMatchObject({
      ...NOTHING,
      standing: [],
      leftOut: [
        `${lineOf(names)} The file has other words there, which stay out too: "Other words.". The file lacks these words of the items, which the items keep: "Second words.".`,
      ],
    });
  }
});

it.each(TYPED_GAPS)(
  'knows the text of such a file by any number that its layout writes, with $gap',
  async ({ make }) => {
    const texts = ['First.', 'Second.\n\nMore.'];
    const project = await typed(texts, { titles: false, prefix: 'Part <$n>: ' }, make);
    await again(project, { 'z.md': 'Last.\n' });
    const { [FILE]: file } = await compiled(project);
    const names = await trashAll(project);
    const files = { ...(await compiled(project)), [FILE]: file!.replaceAll('Part ', 'Part 1') };
    const result = await again(project, files);
    expect(result).toMatchObject({ newItems: 0, leftOut: [], standing: [lineOf(names)] });
  },
);

it('takes a file in where it holds no text of its items in the Trash', async () => {
  const project = await taken({ [FILE]: 'First.\n' });
  await wrapped(await openInMemory(project.dir, project.files), { prefix: '::: first\n\n' });
  await trashAll(project);
  const result = await again(project, { [FILE]: '::: first\n\nAll new.\n' });
  expect(result).toMatchObject({ newItems: 1, leftOut: [], standing: [] });
  expect((await again(project)).newItems).toBe(0);
});

it('makes no item for a folder whose one file stays out', async () => {
  const project = await taken({ 'in/a.md': 'First.\n' });
  const opened = await openInMemory(project.dir, project.files);
  const item = flatten(opened.binder).find(
    ({ metadata }) => metadata?.custom[FIELD] === 'in/a.md',
  )!;
  trash(item, opened.binder);
  const folder = flatten(opened.binder).find(({ metadata }) => metadata?.custom[FIELD] === 'in')!;
  trash(folder, opened.binder);
  await saveProject(opened, {});
  const { newItems, standing } = await again(project);
  expect({ newItems, lines: standing.length }).toEqual({ newItems: 0, lines: 1 });
});
