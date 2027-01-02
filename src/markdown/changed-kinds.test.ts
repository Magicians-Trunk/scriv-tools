import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { include } from '../../test/compile-project.ts';
import {
  blank,
  fromFolder,
  ingested,
  inOwnStyle,
  inUse,
  put,
  tried,
} from '../../test/ingested-folder.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { textBytes } from '../project/files.ts';
import { changedKinds } from './changed-kinds.ts';

/** The kinds of change of a folder of files, which a new project takes in. */
const kindsOf = async (texts: Record<string, string>) =>
  changedKinds(await tried(await fromFolder(texts)));

/** The one kind of change of a file. */
async function kindOf(text: string) {
  const kinds = await kindsOf({ 'a.md': text });
  expect(kinds).toHaveLength(1);
  return kinds[0]!;
}

describe('changedKinds', () => {
  it('names none where each file comes back the same', async () => {
    expect(await kindsOf({ 'a.md': '# T\n\n* a\n\ntext\n', 'b.md': '# B\n' })).toEqual([]);
  });

  it.each([
    [
      'items',
      '# T\n\n- Fill it\n- Boil it\n',
      { was: '- Fill it\n- Boil it', now: '* Fill it\n* Boil it' },
    ],
    [
      'wraps',
      '# T\n\nOne line\nand one more.\n',
      { was: 'One line\nand one more.', now: 'One line and one more.' },
    ],
    ['headings', 'Title\n=====\n', { was: 'Title\n=====', now: '# Title' }],
    ['more', '# T\n## B\n', { was: '# T\n## B', now: '# T\n\n## B' }],
    ['fewer', '# T\n\n* a\n\n\n* b\n', { was: '* a\n\n\n* b', now: '* a\n\n* b' }],
    ['looks', '# T\n\nSo _new_.\n', { was: 'So _new_.', now: 'So *new*.' }],
  ])('gives a place of the kind "%s" before and after', async (kind, text, example) => {
    expect(await kindOf(text)).toMatchObject({
      kind,
      files: ['a.md'],
      keepsMeaning: true,
      example: { file: 'a.md', ...example },
    });
  });

  it.each([
    ['- x\n- y\n', '* a\n', 'A bullet becomes a dash.'],
    ['+ x\n+ y\n', '* a\n', 'A bullet becomes a plus sign.'],
    ['* x\n* y\n', '- a\n', 'A bullet becomes a star.'],
    [
      '| A |\n| --- |\n| b |\n\ntext\n',
      '| A |\n| :-- |\n| b |\n\ntext\n',
      'A column that lines up on the left names no side.',
    ],
    [
      '| A |\n| :-- |\n| b |\n\ntext\n',
      '| A |\n| --- |\n| b |\n\ntext\n',
      'A column that names no side lines up on the left.',
    ],
  ])('says what happens where most files write %j', async (usual, other, says) => {
    const project = await inOwnStyle({ 'a.md': other, 'b.md': usual, 'c.md': usual });
    const [found, ...more] = await changedKinds(await tried(project));
    expect(found).toMatchObject({ files: ['a.md'], says: expect.stringContaining(says) });
    expect(more).toEqual([]);
  });

  it('says that a wide space at the start of a cell goes away', async () => {
    const text = '| A |\n| :----- |\n| \u3000b |\n\ntext\n';
    expect(await kindOf(text)).toMatchObject({
      kind: 'cellSpaces',
      keepsMeaning: false,
      example: { was: '| \u3000b |', now: '| b |' },
    });
  });

  it('shows the end of a file whose last line of spaces loses them', async () => {
    const [found, ...more] = await changedKinds(
      await tried(await blank({ 'a.md': '# T\n\nx\n \n' })),
    );
    expect(found).toMatchObject({ kind: 'spaces', example: { was: 'x\n \n', now: 'x\n\n' } });
    expect(more).toEqual([]);
  });

  it('says how many items of the Draft its compile has read, and counts each once', async () => {
    const looked: [number, number][] = [];
    const review = await tried(await fromFolder({ 'a.md': '# T\n\n- Fill it\n', 'b.md': '# B\n' }));
    await changedKinds({ ...review, onLooked: (...far) => looked.push(far) });
    const items = looked[0]![1];
    expect(new Set(looked.map(([, all]) => all))).toEqual(new Set([items]));
    expect(looked.map(([far]) => far)).toEqual(
      Array.from({ length: items }, (_each, at) => at + 1),
    );
  });

  it('gives a place of a table and of a link by its label', async () => {
    const table = await kindsOf({ 'a.md': '# T\n\n| A |\n|---|\n| b |\n\nend\n' });
    expect(table.map(({ kind, example }) => [kind, example?.was, example?.now])).toEqual([
      ['tables', '|---|', '| :----- |'],
    ]);
    const link = await kindOf('# T\n\nSee [l][r].\n\n[r]: https://site.example\n');
    expect(link).toMatchObject({
      kind: 'links',
      example: { was: 'See [l][r].', now: 'See [l](https://site.example).' },
    });
  });

  it('counts the files of each kind, the most first, and shows the shortest place', async () => {
    const kinds = await kindsOf({
      'a.md': '# T\n\n- A long item of a list\n',
      'b.md': '# T\n\n- b\n',
      'c.md': '# T\n\none\ntwo\n',
    });
    expect(kinds.map(({ kind, files, example }) => [kind, files, example?.file])).toEqual([
      ['items', ['a.md', 'b.md'], 'b.md'],
      ['wraps', ['c.md'], 'c.md'],
    ]);
  });

  it.each([
    ['lineEnds', '# T\r\n'],
    ['byteOrder', '\uFEFF# T\n'],
    ['lastLineAdded', '# T\n\n* a'],
  ])('gives no place for the kind "%s", which no line shows', async (kind, text) => {
    const found = await kindOf(text);
    expect(found.kind).toBe(kind);
    expect(found.example).toBeUndefined();
  });

  it('gives no place for text that goes to another place of the file', async () => {
    const kinds = await kindsOf({ 'a.md': '# T\n\nx[^cf1]\n\n[^cf1]: n\n\ny\n' });
    const moved = kinds.find(({ kind }) => kind === 'moved');
    expect(moved).toMatchObject({ files: ['a.md'], keepsMeaning: true });
    expect(moved!.example).toBeUndefined();
  });

  it('names a change that has no kind of its own as another', async () => {
    const found = await kindOf('# T\n\nThe <$title> here.\n');
    expect(found).toMatchObject({ kind: 'other', keepsMeaning: false });
  });

  it.each([
    ['punctuation', '# T\n\nx — y'],
    ['unescaped', '# T\n\n\\<$title>'],
  ])('names the kind "%s" with its place', async (kind, text) => {
    const [found] = await changedKinds(await tried(await inUse({ 'a.md': text })));
    expect(found).toMatchObject({ kind, keepsMeaning: false, example: { file: 'a.md' } });
  });

  it('names no punctuation for the first files of a blank project', async () => {
    const found = await changedKinds(await tried(await blank({ 'a.md': '# T\n\nx — y' })));
    expect(found.map(({ kind }) => kind)).not.toContain('punctuation');
  });

  it('names the kinds with no place where an old item stops the compile', async () => {
    const project = await inUse({ 'old.md': '# Old\n\ntext' });
    await ingested(project);
    const names = [...project.files.all()].map(([name]) => name);
    const old = names.find((name) => name.endsWith('/content.rtf'))!;
    await put(project, { 'a.md': '# T\n\n- a\n\n' });
    const review = await tried(project);
    // An item that includes itself stops each compile.
    const itself = rtfDocument(include(path.basename(path.dirname(old))));
    await review.editing.project.files.promises.writeFile(old, textBytes(itself));
    const kinds = await changedKinds(review);
    expect(kinds.map(({ kind, example }) => [kind, example])).toEqual([
      ['items', undefined],
      ['lastLineLost', undefined],
    ]);
  });

  it('writes nothing in the project', async () => {
    const project = await blank({ 'a.md': '# T\n\n- a\n' });
    const before = [...project.files.all()].map(([file]) => file);
    await changedKinds(await tried(project));
    expect([...project.files.all()].map(([file]) => file)).toEqual(before);
  });
});
