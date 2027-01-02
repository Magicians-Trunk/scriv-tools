import { describe, expect, it } from 'vite-plus/test';
import {
  again,
  itemsOf,
  SECTION_GAPS,
  SECTIONS,
  taken,
  trash,
  wrapped,
} from '../../test/ingest-again.ts';
import { compiled, FIELD, modelOf, titledTexts } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { separated } from '../../test/separators-table.ts';
import { typed, TYPED_GAPS, without } from '../../test/typed-sections.ts';
import { plainDocument } from '../document/document.ts';
import { flatten, openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { textsOf } from './front-holder.ts';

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

/** The words of a text, with the marks of Markdown. */
const inWords = (text: string) => text.split(/\s+/);

/** What an ingest of a file says and does, and the texts of the items outside the Trash after it. */
async function takes(project: Blank, file: string) {
  const result = await again(project, { [FILE]: file });
  return { ...result, texts: (await liveTexts(project)).map(({ text }) => text) };
}

/** The items of the file outside the Trash, each with its title and its text. */
async function liveTexts(project: Blank) {
  const model = await modelOf(project, 'GitHub');
  const inTrash = flatten(model.project.binder.filter(({ type }) => type === 'TrashFolder'));
  const live = flatten(model.project.binder).filter(
    (item) => item.metadata?.custom[FIELD] === FILE && !inTrash.includes(item),
  );
  return await Promise.all(
    live.map(async ({ id, title }) => ({ title, text: (await textsOf(model, id)).join('|') })),
  );
}

/** Ingests the same file once more, which makes and changes no item, and gives what that says. */
async function changesNothing(project: Blank) {
  const before = await liveTexts(project);
  const result = await again(project);
  expect(result).toMatchObject({ newItems: 0, changedItems: 0 });
  expect(await liveTexts(project)).toEqual(before);
  return result;
}

describe.each(SECTION_GAPS)(
  'a file with new text beside items in the Trash, with $gap',
  ({ make }) => {
    const trashed = async (file: string, layouts: typeof titledTexts | undefined = titledTexts) => {
      const project = await taken({ [FILE]: file }, layouts, make);
      return { project, names: await trashAll(project) };
    };

    it.each([
      [
        'the same heading',
        '# Introduction\n\nOld text here.\n',
        '# Introduction\n\nAll new.\n\nMore of it.\n',
      ],
      ['the same heading above a new one', '# Top\n\nOld.\n', '# Top\n\n## Under\n\nAll new.\n'],
      [
        'the same front matter',
        '---\ntitle: T\n---\n\n# A\n\nOld.\n',
        '---\ntitle: T\n---\n\n# Z\n\nAll new.\n',
      ],
      ['a list with new items', '# A\n\n* one\n* two\n', '# A\n\n* three\n* four\n'],
    ])('comes in whole where only its page has %s', async (_, was, now) => {
      for (const layouts of [titledTexts, undefined]) {
        const { project } = await trashed(was, layouts);
        const { leftOut, standing, newItems, files } = await takes(project, now);
        expect({ leftOut, standing }).toEqual({ leftOut: [], standing: [] });
        expect(newItems).toBeGreaterThan(0);
        expect(inWords(files[FILE]!)).toEqual(inWords(now));
        // A section with no text of its own can have another number of empty lines below it.
        expect(now.includes('## ') || files[FILE] === now).toBe(true);
        await changesNothing(project);
      }
    });

    it.each([
      ['above the new text', 'Hello.\n\nNew one.\n\nNew two.\n'],
      ['in the middle of it', 'New one.\n\nHello.\n\nNew two.\n'],
      ['below it', 'New one.\n\nNew two.\n\nHello.\n'],
    ])('comes in without a line that an item in the Trash holds, %s', async (_, now) => {
      const { project, names } = await trashed('Hello.\n\nOld.\n', undefined);
      const { leftOut, standing, newItems, texts } = await takes(project, now);
      expect({ standing, newItems, texts }).toEqual({
        standing: [],
        newItems: 1,
        texts: ['New one.|New two.'],
      });
      const lacks = 'The file lacks these words of the item, which the item keeps: "Old.".';
      expect(leftOut).toEqual([
        `a.md: "Hello." stays in the Trash, in ${names[0]}. So the ingest does not add it again. To take it in, put it in an item of this file in the project. ${lacks}`,
      ]);
      const { leftOut: then } = await changesNothing(project);
      expect(then).toEqual([
        `a.md: it holds the text of ${names[0]}, which is in the Trash. So the ingest does not add that text again. ${lacks}`,
      ]);
    });

    it.each(['New Hello.', 'Hello. And more.', 'Hel.'])(
      'comes in with a paragraph that is only like one in the Trash: %s',
      async (words) => {
        const { project } = await trashed('Hello.\n\nOld.\n', undefined);
        const now = `New one.\n\n${words}\n\nNew two.\n`;
        const { leftOut, standing, files } = await takes(project, now);
        expect({ leftOut, standing, file: files[FILE] }).toEqual({
          leftOut: [],
          standing: [],
          file: now,
        });
        await changesNothing(project);
      },
    );

    it('comes in with the line once a person puts it in the item', async () => {
      const { project } = await trashed('Hello.\n\nOld.\n', undefined);
      await takes(project, 'Hello.\n\nNew one.\n');
      const model = await openInMemory(project.dir, project.files);
      const inTrash = new Set(
        flatten(model.binder.filter(({ type }) => type === 'TrashFolder')).map(({ id }) => id),
      );
      const { id } = (await itemsOf(project, FILE)).find((item) => !inTrash.has(item.id))!;
      const content = plainDocument('Hello.\n\nNew one.');
      await saveProject(model, { documents: new Map([[id, { content }]]) });
      const { leftOut, files } = await again(project);
      expect({ leftOut, file: files[FILE]!.trimEnd() }).toEqual({
        leftOut: [],
        file: 'Hello.\n\nNew one.',
      });
    });

    it('comes in without the sections that the Trash holds', async () => {
      const { project, names } = await trashed(SECTIONS);
      const now = SECTIONS.replace('Second words.', 'Other text.');
      const { leftOut, standing, newItems } = await takes(project, now);
      expect({ leftOut, newItems }).toEqual({ leftOut: [], newItems: 1 });
      expect(await liveTexts(project)).toEqual([{ title: 'B', text: 'Other text.' }]);
      expect(standing).toEqual([
        `a.md: "A", "First words." stay in the Trash, in ${names[0]}. So the ingest does not add them again. To take them in, put them in an item of this file in the project.`,
      ]);
      await changesNothing(project);
    });

    it.each([
      ['a quote with one more paragraph', '> one\n>\n> two\n', '> one\n>\n> two\n>\n> three'],
      ['a list with one more item', '* one\n* two\n', '* one\n* two\n* three'],
    ])('names a block that has old words and new ones: %s', async (_, was, block) => {
      const { project, names } = await trashed(was, undefined);
      const { leftOut, standing, texts } = await takes(
        project,
        `New one.\n\n${block}\n\nNew two.\n`,
      );
      const words = 'one two three';
      expect({ standing, texts }).toEqual({ standing: [], texts: ['New one.|New two.'] });
      expect(leftOut).toEqual([
        `a.md: "${words}" stays out. It holds text of ${names[0]}, which is in the Trash, beside other words, and nothing tells which words are new. To take it in, put it in an item of this file in the project.`,
      ]);
      await changesNothing(project);
    });

    it('names an item in one line of the next ingest, where its text stands at two places', async () => {
      const { project, names } = await trashed('* one\n* two\n\nOld.\n', undefined);
      const now = '* one\n* two\n\nOld.\n\nNew.\n\n* one\n* two\n* three\n\nMore.\n';
      expect((await takes(project, now)).texts).toEqual(['New.|More.']);
      const { leftOut, standing } = await changesNothing(project);
      expect({ leftOut, standing }).toEqual({
        leftOut: [
          `a.md: it holds the text of ${names[0]}, which is in the Trash. So the ingest does not add that text again. The file has other words there, which stay out too: "three".`,
        ],
        standing: [],
      });
    });

    it.each([
      ['a picture', '![A dog](dog.png)'],
      ['a table', '| a | b |\n| - | - |\n| c | d |'],
      ['code', '```\nx();\n```'],
    ])('adds no %s again that the Trash holds', async (_, block) => {
      const { project } = await trashed(`${block}\n\nOld.\n`, undefined);
      const { texts, leftOut } = await takes(project, `${block}\n\n---\n\nAll new.\n`);
      expect(texts.join()).toContain('All new.');
      expect(texts.join()).not.toMatch(/dog|x\(\)|\bd\b/);
      expect(leftOut).toEqual([expect.stringContaining('in the Trash')]);
      const { leftOut: then } = await changesNothing(project);
      expect(then).toEqual([expect.not.stringContaining('other words')]);
    });

    it.each([0, 2])(
      'comes in where the layout writes %i hashes before a title',
      async (hashCount) => {
        const project = await taken({ [FILE]: SECTIONS }, titledTexts, make);
        await wrapped(await openInMemory(project.dir, project.files), { titles: true, hashCount });
        const was = (await compiled(project))[FILE]!;
        await trashAll(project);
        const { newItems, standing } = await takes(
          project,
          was.replace('Second words.', 'All new.'),
        );
        expect(newItems).toBe(1);
        expect(standing).toEqual([expect.stringContaining('"First words." stay')]);
        await changesNothing(project);
      },
    );

    it('stays out with its other words where it has no new text', async () => {
      const { project, names } = await trashed('# A\n\n* one\n* two\n\nOld.\n');
      const now = '# A\n\n* one\n* two\n* three\n';
      for (const _ of [1, 2]) {
        expect(await again(project, { [FILE]: now })).toMatchObject({
          ...NOTHING,
          standing: [],
          leftOut: [
            `${lineOf(names)} The file has other words there, which stay out too: "three". The file lacks these words of the item, which the item keeps: "Old.".`,
          ],
        });
      }
    });
  },
);

it.each([
  ['above the new text', '* a\n* b\n\nNew one.\n\nNew two.\n'],
  ['in the middle of it', 'New one.\n\n* a\n* b\n\nNew two.\n'],
  ['below it', 'New one.\n\nNew two.\n\n* a\n* b\n'],
])('keeps the empty lines of the new text, with the old list %s', async (_, now) => {
  const project = await blocksTaken('* a\n* b\n', SPACINGS.unspaced);
  const single = { type: 'Single', text: '' } as const;
  await separated(await openInMemory(project.dir, project.files), single, 'all');
  await trashAll(project);
  const { standing, files } = await takes(project, now);
  expect(standing).toEqual([expect.stringContaining('"a b" stays in the Trash')]);
  expect(files[FILE]).toBe('New one.\n\nNew two.\n');
  await changesNothing(project);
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
