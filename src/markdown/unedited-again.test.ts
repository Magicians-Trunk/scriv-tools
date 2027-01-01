import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf } from '../../test/ingest-again.ts';
import { compiled, fromFolder, ingested } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { readForEditing } from '../edit/editable.ts';
import { openInMemory } from '../project/project.ts';

const TABLE = '| A | B |\n|---|---|\n| 1 | 2 |\n';

/** A project from a folder that took `a.md` in with an item for each of its sections. */
async function inItems(text: string): Promise<Blank> {
  const project = await fromFolder({ 'a.md': text });
  await ingested(project, 'GitHub', undefined, undefined, 'items');
  return project;
}

/** The style and the words of each paragraph of the first item of `a.md`. */
async function paragraphsOf(project: Blank): Promise<[string | undefined, string][]> {
  const [item] = await itemsOf(project, 'a.md');
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const document = await model.documents.promises.text(item!.id);
  return readParagraphs(model.project, document).map(({ style, text }) => [
    style,
    text.map((piece) => piece.text).join(''),
  ]);
}

/** The words and the address of each link in the first item of `a.md`. */
async function linksIn(project: Blank) {
  const [item] = await itemsOf(project, 'a.md');
  const model = await readForEditing(await openInMemory(project.dir, project.files));
  const document = await model.documents.promises.text(item!.id);
  return readParagraphs(model.project, document).flatMap(({ text }) =>
    text.flatMap(({ text: words, link }) => (link === undefined ? [] : [[words, link]])),
  );
}

describe('ingestByRules again: a file that nobody edited', () => {
  it.each([
    ['a table right before a heading', `${TABLE}\n## H\n\nx\n`],
    ['a table with two empty lines after it', `${TABLE}\n\n## H\n\nx\n`],
    ['a table with no empty line after it', `${TABLE}## H\n\nx\n`],
    [
      'a table that opens a section, and one that ends it',
      `${TABLE}\n## H\n\n${TABLE}\n# I\n\nx\n`,
    ],
    ['two quotes with no space after their marks', '>a\n\n>b\n\n## H\n\nx\n'],
    ['a quote with no space after its mark, and one with it', '>a\n\n> b\n\n## H\n\nx\n'],
    ['quotes whose lines go on', '>**N:** a\nc\n\n>**N:** b\n> d\n\n\n## H\n\nx\n'],
  ])('changes nothing, and takes an edit elsewhere: %s', async (_, text) => {
    const project = await inItems(text);
    const before = (await compiled(project))['a.md']!;
    const same = await again(project);
    expect(same).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
    expect(same.files).toEqual({ 'a.md': before });
    const edited = await again(project, { 'a.md': text.replace(/x\n$/, 'y\n') });
    expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    expect(edited.files).toEqual({ 'a.md': before.replace(/x\n$/, 'y\n') });
  });

  it('takes an edit of a cell of a table right before a heading', async () => {
    const text = `${TABLE}\n## H\n\nx\n`;
    const project = await inItems(text);
    const edited = await again(project, { 'a.md': text.replace('| 2 |', '| 3 |') });
    expect(edited).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(edited.files['a.md']).toContain('| 1 | 3 |\n');
  });

  it.each([
    ['one paragraph', '>a\n\nEnd.\n', '> a\n\nEnd.\n', [['Block Quote', 'a']]],
    [
      'two paragraphs',
      '>a\n>\n>b\n\nEnd.\n',
      '> a\n> \n> b\n\nEnd.\n',
      [
        ['Block Quote', 'a'],
        ['Block Quote', 'b'],
      ],
    ],
  ])(
    'holds a quote of %s with no space after its marks in the style of a quote',
    async (_, text, written, quote) => {
      const project = await inItems(text);
      expect(await paragraphsOf(project)).toEqual([...quote, [undefined, 'End.']]);
      expect(await compiled(project)).toEqual({ 'a.md': written });
    },
  );

  it.each([
    ['in another section', '[full text][my-note]', '# B\n\nw\n\n'],
    ['in the same section', '[full text][my-note]', ''],
    ['with the words of the link', '[my-note][]', '# B\n\nw\n\n'],
    ['named by the link alone', '[my-note]', '# B\n\nw\n\n'],
    ['of bold words', '[**full** text][my-note]', ''],
    ['named across two lines', '[full text][my\nnote]', '[my note]: https://example.com/note\n\n'],
  ])(
    'takes an edit beside a link whose definition is %s, and keeps the link',
    async (_, link, between) => {
      const text = `# A\n\nTake the ${link} for x.\n\n${between}[my-note]: https://example.com/note\n`;
      const project = await inItems(text);
      const before = (await compiled(project))['a.md']!;
      expect(before).toContain('](https://example.com/note) for x.');
      const edited = await again(project, { 'a.md': text.replace('for x.', 'for x now.') });
      expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
      expect(edited.files).toEqual({ 'a.md': before.replace('for x.', 'for x now.') });
      expect((await linksIn(project)).length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['a picture', '![a chart][pic]', '', '![a chart](https://example.com/pic.png)'],
    [
      'a picture whose words wrap',
      '![a\nchart][pic]',
      '',
      '![a chart](https://example.com/pic.png)',
    ],
    [
      'a picture with a title',
      '![a chart][pic]',
      ' "The \\"best\\" title"',
      '![a chart](https://example.com/pic.png "The \\"best\\" title")',
    ],
  ])(
    'takes an edit beside %s that names a definition, and keeps it',
    async (_, typed, title, held) => {
      const text = `# A\n\nSee ${typed} for x.\n\n[pic]: https://example.com/pic.png${title}\n`;
      const project = await inItems(text);
      const before = (await compiled(project))['a.md']!;
      const first = await paragraphsOf(project);
      expect(first).toContainEqual([undefined, `See ${held} for x.`]);
      const edited = await again(project, { 'a.md': text.replace('for x.', 'for x now.') });
      expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
      expect(edited.files).toEqual({ 'a.md': before.replace('for x.', 'for x now.') });
      expect(await paragraphsOf(project)).toEqual(
        first.map(([style, words]) => [style, words.replace('for x.', 'for x now.')]),
      );
    },
  );

  it('takes an edit beside a picture in a link, and the project holds both', async () => {
    const text =
      '# A\n\nSee [![a chart][pic]][page] for x.\n\n[pic]: https://example.com/pic.png "Best"\n[page]: https://example.com/page\n';
    const project = await inItems(text);
    const edited = await again(project, { 'a.md': text.replace('for x.', 'for x now.') });
    expect(edited).toMatchObject({ leftOut: [], newItems: 0, changedItems: 1 });
    const picture = '![a chart](https://example.com/pic.png "Best")';
    expect(await paragraphsOf(project)).toContainEqual([undefined, `See ${picture} for x now.`]);
    expect(await linksIn(project)).toEqual([
      [picture, { kind: 'address', address: 'https://example.com/page' }],
    ]);
  });
});

describe('ingestByRules again: a table that loses its rows', () => {
  const HEAD = '| A | B |\n| --- | --- |\n';
  const ROWS = '| 1 | 2 |\n| 3 | 4 |\n';

  it.each([
    ['right before a heading', '\n## H\n\nx\n'],
    ['before a paragraph', '\nx\n'],
    ['at the end of the file', ''],
  ])('names a table %s that is cut to its heading row, and keeps it whole', async (_, after) => {
    const text = `First.\n\n${HEAD}${ROWS}${after}`;
    const project = await inItems(text);
    const [files, held] = [await compiled(project), await paragraphsOf(project)];
    const cut = await again(project, { 'a.md': text.replace(ROWS, '') });
    expect(cut).toMatchObject({ newItems: 0, changedItems: 0 });
    expect(cut.leftOut).toEqual([
      expect.stringContaining('so a table of a heading row alone has no place'),
    ]);
    expect(cut.files).toEqual(files);
    expect(await paragraphsOf(project)).toEqual(held);
  });

  it('takes one row of two away', async () => {
    const text = `First.\n\n${HEAD}${ROWS}\n## H\n\nx\n`;
    const project = await inItems(text);
    const cut = await again(project, { 'a.md': text.replace('| 3 | 4 |\n', '') });
    expect(cut).toMatchObject({ leftOut: [], changedItems: 1 });
    const words = (await paragraphsOf(project)).map(([, each]) => each);
    expect(words.filter(Boolean)).toEqual(['First.', 'A', 'B', '1', '2']);
  });
});
