/** HTML tags in a sentence, by the rules path. */
import { describe, expect, it } from 'vite-plus/test';
import {
  blank,
  compiled,
  escaping,
  fromFolder,
  ingested,
  modelOf,
  put,
  ROOT,
} from '../../test/ingested-folder.ts';
import { again } from '../../test/ingest-again.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { markdownMeaning } from './markdown-meaning.ts';
import { openInMemory } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';

const reasonsOf = ({ classification }: Awaited<ReturnType<typeof ingested>>) =>
  classification.files.flatMap(({ constructs }) => constructs.flatMap(({ why }) => why ?? []));

const file = (block: string) => `# H\n\nBefore.\n\n${block}\n\nAfter.\n`;

const BLOCKS = {
  'a line break': 'One<br>two **bold** and `code`.',
  'a pair of tags': 'H<sub>2</sub>O is [water](https://a.example).',
  'a span with an attribute': '<span class="a_b*c*">x</span> and *more*',
  'tags in a list': '* a<br>b **c**\n* H<sub>2</sub>O',
  'tags in a table': '| a<br>b | c |\n| --- | --- |\n| **d** | H<sub>2</sub>O |',
  'tags in a quote': '> a<br>b **c**',
  'tags in a heading': '## a <sup>b</sup>',
  'two keys side by side': 'Press <kbd>A</kbd><kbd>B</kbd> and **go**.',
  'a key alone': 'Press <kbd>A</kbd> and **go**.',
  'tags side by side': '<b><i>x</i></b> *y*',
  'a tag in a link': '[a<br>b](https://a.example)',
  'a tag in a key': '<kbd>A<br>B</kbd> z',
  'a tag around the words of a key': '<kbd><span>B</span></kbd> z',
  'a tag in a key in a list': '* x <kbd>A<br>B</kbd>',
  'marks in the attribute of a tag': '<img src="*a*b"> **c**',
} as const;

describe.each([
  ['a project from a folder', fromFolder],
  ['a blank project', blank],
])('HTML in a sentence, in %s', (_name, make) => {
  it.each(Object.entries(BLOCKS))('comes in raw alone: %s', async (_block, block) => {
    const project = await make({ 'a.md': file(block) });
    expect(reasonsOf(await ingested(project))).toEqual([]);
    const { 'a.md': text } = await compiled(project);
    expect(markdownMeaning(text!)).toEqual(markdownMeaning(file(block)));
  });
});

describe('a tag over a line end', () => {
  it('makes its paragraph raw markup', async () => {
    const block = 'One <span\nclass="x">two</span> **bold**.';
    const project = await fromFolder({ 'a.md': file(block) });
    expect(reasonsOf(await ingested(project))).toEqual(['html']);
    expect(await compiled(project)).toEqual({ 'a.md': file(block) });
  });
});

describe('a compile that escapes special characters', () => {
  it('writes each tag as it stands, also in a cell', async () => {
    const block = 'One<br>two.\n\n| a<br>b | c |\n| --- | --- |\n| d | e |';
    const project = await fromFolder({ 'a.md': file(block) }, escaping);
    await ingested(project);
    const { 'a.md': text } = await compiled(project);
    expect(text).toContain('One<br>two.');
    expect(text).toContain('a<br>b');
  });
});

describe('the formatting beside a tag', () => {
  it('stays in the styles of the project, with the tag in a style of its own', async () => {
    const project = await fromFolder({ 'a.md': file('a<br>b **c**') });
    const { result } = await ingested(project);
    expect(result.tagStyle).toEqual({ style: 'Inline Markup', format: 'GitHub' });
    const opened = await openInMemory(project.dir, project.files);
    expect(opened.styles.find(({ name }) => name === 'Inline Markup')?.type).toBe('Char');
  });

  it('makes a table raw markup where the compile escapes a break, and the format can take no style', async () => {
    const table = '| a<br>b | c |\n| :----- | :----- |\n| d | e |';
    const project = await fromFolder({ 'a.md': file(table) }, escaping);
    const model = await modelOf(project, 'GitHub');
    const theirs = { ...model, format: { ...model.format, file: '/other/GitHub.scrformat' } };
    const { files } = await classifyFolder(theirs, ROOT, styleRoles(model.project));
    const raw = files[0]!.constructs.filter(({ why }) => why !== undefined);
    expect(raw.map(({ kind, why }) => [kind, why])).toContainEqual(['table', 'html']);
  });

  it('is as it was where the format can take no style', async () => {
    const project = await fromFolder({ 'a.md': file('a<br>b') });
    const model = await modelOf(project, 'GitHub');
    const theirs = { ...model, format: { ...model.format, file: '/other/GitHub.scrformat' } };
    const { files, tagStyle } = await classifyFolder(theirs, ROOT, styleRoles(model.project));
    expect(tagStyle).toBeUndefined();
    expect(files[0]!.constructs.map(({ why }) => why)).toContain('html');
  });
});

describe('a second ingest', () => {
  it('takes in a file whose one tag of a pair went', async () => {
    const project = await fromFolder({ 'a.md': file('H<sub>2</sub>O **x**') });
    await ingested(project);
    const changed = file('H<sub>2O **x**');
    await put(project, { 'a.md': changed });
    expect((await ingested(project)).result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': changed });
  });

  it('takes a change to a tag and to the text beside it in', async () => {
    const project = await fromFolder({ 'a.md': file('One<br>two **bold**.') });
    await ingested(project);
    const changed = file('One<hr>two *bold* H<sub>2</sub>O.');
    await put(project, { 'a.md': changed });
    expect((await ingested(project)).result.leftOut).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': changed });
  });
});

describe.each([
  ['a second ingest', again],
  ['an uncompile', uncompiled],
])('a later edit, by %s', (_name, run) => {
  it.each([
    ['a tag that becomes text', 'a<br>b *c*<hr>', 'a\\<br>b *c*<hr>'],
    ['text that becomes a tag', 'a\\<br>b *c*<hr>', 'a<br>b *c*<hr>'],
    ['text beside a tag with marks in it', 'x <img src="*a*b"> one', 'x <img src="*a*b"> two'],
    ['a tag that gains a mark', 'x <img src="ab"> *i*', 'x <img src="a*b"> *i*'],
    ['a space between two keys', '<kbd>A</kbd><kbd>B</kbd> x', '<kbd>A</kbd> <kbd>B</kbd> x'],
    ['one of two keys that goes', '<kbd>A</kbd><kbd>B</kbd> x', '<kbd>A</kbd> x'],
    ['text beside a key with a tag in it', '<kbd>A<br>B</kbd> z', '<kbd>A<br>B</kbd> y'],
  ])('comes in: %s', async (_edit, was, now) => {
    const project = await fromFolder({ 'a.md': file(was) });
    await ingested(project);
    const { files, leftOut } = await run(project, { 'a.md': file(now) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': file(now) }, leftOut: [] });
  });
});

/** Bold and italic text with a tag inside its marks. */
const IN_LOOKS = [
  '**a<br>b** one',
  '**a <i>b</i>** one',
  '***c<br>d*** one',
  '*a <i>b</i> c* one',
  '**<span>x</span>** one',
  '**a <kbd>B</kbd> c** one',
  '*a <img src="x*y"> b* one',
];

/** A project whose compile writes the marks of a look around the code in it. */
const around = async (block: string) => ({
  ...(await fromFolder({ 'a.md': file(block) })),
  style: { looksAroundCode: true },
});

describe('a tag inside the marks of bold or italics', () => {
  it.each(IN_LOOKS)('stays inside them where they go around code: %s', async (block) => {
    const project = await around(block);
    expect(reasonsOf(await ingested(project))).toEqual([]);
    expect(await compiled(project)).toEqual({ 'a.md': file(block) });
  });

  it.each(IN_LOOKS)(
    'keeps its paragraph raw markup where they close before it: %s',
    async (block) => {
      const project = await fromFolder({ 'a.md': file(block) });
      expect(reasonsOf(await ingested(project))).toEqual(['tagLook']);
      expect(await compiled(project)).toEqual({ 'a.md': file(block) });
    },
  );

  it.each(
    [again, uncompiled].flatMap((run) =>
      [around, async (block: string) => fromFolder({ 'a.md': file(block) })].flatMap((make) =>
        IN_LOOKS.map((block) => ({ run, make, block })),
      ),
    ),
  )('takes a later edit beside it in: $block', async ({ run, make, block }) => {
    const project = await make(block);
    await ingested(project);
    const now = file(block.replace('one', 'two'));
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});
