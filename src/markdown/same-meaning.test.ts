import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf, taken } from '../../test/ingest-again.ts';
import {
  blank,
  compiled,
  converting,
  escaping,
  fromFolder,
  ingested,
  modelOf,
  ROOT,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { readForEditing } from '../edit/editable.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { openInMemory } from '../project/project.ts';
import { plainText } from '../compare/text-compare.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';
import { unmatchedConstructs } from './unmatched-constructs.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

/** The style of what comes in as it stands. */
const RAW = 'Raw Markup';

/** The paragraphs with text that the project holds of a file: the style of each, and its text. */
async function heldOf(project: Blank, file: string): Promise<[string | undefined, string][]> {
  const editing = await readForEditing(await openInMemory(project.dir, project.files));
  const held: [string | undefined, string][] = [];
  for (const { id } of await itemsOf(project, file)) {
    const paragraphs = readParagraphs(editing.project, await editing.documents.promises.text(id));
    held.push(
      ...paragraphs.map(({ style, text }): [string | undefined, string] => [
        style,
        plainText(text),
      ]),
    );
  }
  return held.filter(([, text]) => text !== '');
}

/** What the dry run names of the folder, as it stands. */
async function namedOf(project: Blank): Promise<string[]> {
  const model = await modelOf(project, 'GitHub');
  const classification = await classifyFolder(model, ROOT, styleRoles(model.project));
  const unmatched = await unmatchedConstructs(model.project.files.promises, ROOT, classification);
  return unmatched.map(({ text }) => text);
}

const MODULE = "import {A} from './_c/a.jsx'\nimport {B} from './_c/b.jsx'";
const COMMENT = '{/*\n  * a\n  * b\n*/}';
const KEYS = 'Press <kbd>A</kbd><kbd>B</kbd> now.';
/** Its two spaces after the language keep it raw markup. */
const FENCE = '  ```js  twoslash\n  a()\n    b()\n  ```';
const ALERT = '> [!TIP]\n> Use **`x`** now.';

/** A page with a fence. */
const withFence = (fence: string) => `# T\n\n${fence}\n\nEnd.\n`;

/** Markdown that a project can't hold as formatting. */
const AS_WRITTEN = [
  { what: 'imports of MDX', file: 'a.mdx', block: MODULE },
  { what: 'an export of MDX', file: 'a.mdx', block: 'export const a = {\n  b: 1,\n\n  c: 2\n}' },
  { what: 'a list in a comment of MDX', file: 'a.mdx', block: COMMENT },
  {
    what: 'an element of MDX with an empty line in its fence',
    file: 'a.mdx',
    block: '<div>\n    ```js\n    a\n\n      b\n    ```\n</div>',
  },
  {
    what: 'a fence of MDX that holds an indented fence',
    file: 'a.mdx',
    block: '````mdx\n<p>\n    ```js\n    a\n    ```\n</p>\n````',
  },
  { what: 'an indented fence', file: 'a.md', block: FENCE },
  { what: 'code in bold in an alert', file: 'a.md', block: ALERT },
];

describe('Markdown that a project holds as it is written', () => {
  it.each(AS_WRITTEN)('compiles to the same file: $what', async ({ file, block }) => {
    const text = `# T\n\n${block}\n\nEnd.\n`;
    const project = await blank({ [file]: text });
    expect(await namedOf(project)).toEqual([block.trimStart()]);
    await ingested(project);
    expect(await compiled(project)).toEqual({ [file]: text });
    expect(await heldOf(project, file)).toEqual([
      ['Heading 1', 'T'],
      ...block
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => [RAW, line]),
      [undefined, 'End.'],
    ]);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it.each([
    { file: 'a.mdx', block: MODULE, was: "b.jsx'", now: "b.jsx'\nimport C from './_c/c.jsx'" },
    { file: 'a.mdx', block: COMMENT, was: '* b', now: '* b\n  * c' },
    { file: 'a.md', block: KEYS, was: '>B<', now: '>C<' },
    { file: 'a.md', block: FENCE, was: 'a()', now: 'aa()' },
    { file: 'a.md', block: ALERT, was: '`x`', now: '`y`' },
  ])('takes a later edit in: $now', async ({ file, block, was, now }) => {
    const text = `# T\n\n${block}\n\nEnd.\n`;
    const project = await taken({ [file]: text });
    const edited = text.replace(was, now);
    expect(await again(project, { [file]: edited })).toMatchObject({
      leftOut: [],
      files: { [file]: edited },
    });
  });

  it('holds the tags of two keys side by side as raw markup, and the text beside them as text', async () => {
    const text = `# T\n\n${KEYS}\n`;
    const project = await blank({ 'a.md': text });
    expect(await namedOf(project)).toEqual([]);
    await ingested(project);
    expect(await heldOf(project, 'a.md')).toEqual([
      ['Heading 1', 'T'],
      [undefined, KEYS],
    ]);
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('says why two keys side by side are raw markup where the format can take no style', async () => {
    const project = await blank({ 'a.md': `# T\n\n${KEYS}\n` });
    const model = await modelOf(project, 'GitHub');
    const theirs = { ...model, format: { ...model.format, file: '/other/GitHub.scrformat' } };
    const { files } = await classifyFolder(theirs, ROOT, styleRoles(model.project));
    expect(files[0]!.problems).toEqual([
      "Line 3 has two texts in the style Keyboard side by side. A project can't hold the two apart, so that text comes in as raw markup.",
    ]);
  });

  it('keeps two keys with text between them in their style', async () => {
    const text = 'Press <kbd>A</kbd> <kbd>B</kbd> now.\n';
    const project = await taken({ 'a.md': text });
    expect(await heldOf(project, 'a.md')).toEqual([[undefined, 'Press A B now.']]);
    expect(await compiled(project)).toEqual({ 'a.md': text });
  });

  it('keeps struck text in an alert, and takes in more of it', async () => {
    const text = '> [!TIP]\n> Use ~~x~~.\n';
    const project = await taken({ 'a.md': text });
    expect(await heldOf(project, 'a.md')).toEqual([['Tip', 'Use x.']]);
    expect(await compiled(project)).toEqual({ 'a.md': text });
    const now = '> [!TIP]\n> Use ~~x~~ or ~~y~~.\n';
    expect(await again(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      files: { 'a.md': now },
    });
  });

  it('keeps an alert with code in struck text as it is written', async () => {
    const text = '> [!TIP]\n> Use ~~`x`~~.\n';
    const project = await taken({ 'a.md': text });
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await heldOf(project, 'a.md')).toContainEqual([RAW, '> Use ~~`x`~~.']);
  });

  it.each([
    ['all of it', FENCE, '```js  twoslash\na()\n  b()\n```'],
    ['its first line', FENCE, FENCE.trimStart()],
  ])('takes in a fence whose indent changes: %s', async (_, was, now) => {
    const project = await taken({ 'a.md': withFence(was) });
    expect(await again(project, { 'a.md': withFence(now) })).toMatchObject({
      leftOut: [],
      files: { 'a.md': withFence(now) },
    });
  });

  it('keeps an alert with formatting that a project holds in its style', async () => {
    const text = '> [!TIP]\n> Use `x` **now**.\n';
    const project = await taken({ 'a.md': text });
    expect(await heldOf(project, 'a.md')).toEqual([['Tip', 'Use x now.']]);
    expect(await compiled(project)).toEqual({ 'a.md': text });
  });
});

const EXPORT = 'export const a = {\n  b: 1,\n\n  c: 2\n}';

describe('an edit that brings code of MDX in, or takes it out', () => {
  const PLAIN = '# T\n\nOne.\n\nTwo.\n\n# U\n\nThree.\n';

  /** A project that starts from a folder with the plain file. */
  async function started(): Promise<Blank> {
    const project = await fromFolder({ 'a.mdx': PLAIN });
    await ingested(project);
    return project;
  }

  it.each([
    ['a comment between two texts', 'One.\n\n', `One.\n\n${COMMENT}\n\n`],
    ['a comment at the end of a section', 'Two.', `Two.\n\n${COMMENT}`],
    ['an export above text', 'One.', `${EXPORT}\n\nOne.`],
    ['an export and a comment at the end', 'Three.', `Three.\n\n${EXPORT}\n\n${COMMENT}`],
    ['code on one line', 'Two.', 'Two.\n\nexport const a = 1'],
  ])('comes in, and goes again: %s', async (_, was, now) => {
    const project = await started();
    const edited = PLAIN.replace(was, now);
    for (const file of [edited, PLAIN]) {
      expect(await again(project, { 'a.mdx': file })).toMatchObject({
        leftOut: [],
        files: { 'a.mdx': file },
      });
    }
  });

  it.each(COMMANDS)('comes in beside raw markup: $command', async ({ run }) => {
    const file = `${MODULE}\n\n# T\n\nOne.\n`;
    const project = await taken({ 'a.mdx': file });
    const now = file.replace('One.', `One.\n\n${COMMENT}`);
    const { files, leftOut } = await run(project, { 'a.mdx': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.mdx': now }, leftOut: [] });
  });

  describe.each(COMMANDS)('with a new element, by $command', ({ run }) => {
    const FENCE_IN = '```js\na\n\nb\n```';
    it.each([
      ['with an empty line in its fence', `<Example>\n${FENCE_IN}\n</Example>`],
      ['with four spaces before it', '    <Example a="b">\n      c\n    </Example>'],
      ['with an empty line in its braces', '<Example>{`\n\n# b\n`}</Example>'],
      ['of HTML', '<div>\n  <b>c</b>\n</div>'],
      ['on one line', '<Example a="b" />'],
      ['around Markdown', '<Example>\n\nWords **in** it.\n\n</Example>'],
    ])('comes in, and goes again: %s', async (_, element) => {
      const file = `${MODULE}\n\n# T\n\nOne.\n\nTwo.\n`;
      const project = await taken({ 'a.mdx': file });
      const ends = [
        file.replace('One.', `One.\n\n${element}`),
        file.replace('Two.', `Two.\n\n${element}`),
      ];
      for (const now of ends.flatMap((end) => [end, file])) {
        const { files, leftOut } = await run(project, { 'a.mdx': now });
        expect({ files, leftOut }).toEqual({ files: { 'a.mdx': now }, leftOut: [] });
      }
    });
  });

  it.each([
    ['with an empty line in its fence', '<Example>\n```js\na\n\nb\n```\n</Example>'],
    ['with four spaces before it', '    <Example a="b">\n      c\n    </Example>'],
  ])('holds a new element as an ingest of the whole file does: %s', async (_, element) => {
    const file = `${MODULE}\n\n# T\n\nOne.\n\nTwo.\n`;
    const now = file.replace('One.', `One.\n\n${element}`);
    const edited = await taken({ 'a.mdx': file });
    await uncompiled(edited, { 'a.mdx': now });
    const whole = await taken({ 'a.mdx': now });
    expect(await heldOf(edited, 'a.mdx')).toEqual(await heldOf(whole, 'a.mdx'));
    expect(await heldOf(edited, 'a.mdx')).toContainEqual([RAW, element.split('\n')[1]]);
  });

  it('stays out of an uncompile with what to do, where the format has no raw markup style', async () => {
    const project = await started();
    const edit = (code: string) => ({ 'a.mdx': PLAIN.replace('Two.', `Two.\n\n${code}`) });
    const { files, leftOut } = await uncompiled(project, edit(COMMENT));
    expect(files).toEqual({ 'a.mdx': PLAIN });
    expect(leftOut).toEqual([expect.stringContaining('add a style to the format')]);
    const line = edit('export const a = 1');
    expect((await uncompiled(project, line)).files).toEqual(line);
  });

  it('gives an edit with new HTML no style, which stays out', async () => {
    const project = await started();
    const now = PLAIN.replace('Two.', '<p>x</p>');
    expect(await again(project, { 'a.mdx': now })).toMatchObject({ files: { 'a.mdx': PLAIN } });
    expect((await modelOf(project, 'GitHub')).format.styles.has(RAW)).toBe(false);
  });
});

/** A table with a cell. */
const tableWith = (cell: string) => `| a | b |\n| :----- | :----- |\n| ${cell} | 2 |\n\nEnd.\n`;

describe('a line break in a table cell', () => {
  it.each(['x<br>y', 'x<br/>y', '**x**<br />y'])('stays in its cell: %s', async (cell) => {
    const project = await taken({ 'a.md': tableWith(cell) });
    expect(await compiled(project)).toEqual({ 'a.md': tableWith(cell) });
    expect(await heldOf(project, 'a.md')).toEqual([
      [undefined, 'a'],
      [undefined, 'b'],
      [undefined, cell.replaceAll('**', '')],
      [undefined, '2'],
      [undefined, 'End.'],
    ]);
  });

  it('stays where the compile converts rich text and escapes no special characters', async () => {
    const project = await taken({ 'a.md': tableWith('x<br>y') }, converting);
    expect((await compiled(project))['a.md']).toContain('x<br>y');
  });

  it('is raw markup alone where the compile escapes special characters', async () => {
    const project = await taken({ 'a.md': tableWith('x<br>y') }, escaping);
    expect((await compiled(project))['a.md']).toContain('| x<br>y | 2 |');
    expect(await heldOf(project, 'a.md')).toContainEqual([undefined, 'x<br>y']);
  });

  it.each(COMMANDS)('takes an edit beside it in: $command', async ({ run }) => {
    const project = await taken({ 'a.md': tableWith('x<br>y') });
    const now = tableWith('x<br>why<br/>z').replace('End', 'The end');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});

/** Files in a project, each as one item. */
async function asOneItem(files: Record<string, string>): Promise<Blank> {
  const project = await blank(files);
  await ingested(project, 'GitHub', undefined, undefined, 'one-item');
  return project;
}

describe('a link to a file whose text stands above its first heading', () => {
  const LINK = 'See [a](x.md).\n';
  const PAGE = 'Intro.\n\n## Then\n\nText.\n';

  it.each([
    ['text', PAGE],
    ['a table', '| a | b |\n| :----- | :----- |\n| 1 | 2 |\n\n## Then\n\nText.\n'],
    ['HTML', '<p>Intro.</p>\n\n## Then\n\nText.\n'],
    ['text under front matter', `---\nname: x\n---\n\n${PAGE}`],
  ])('keeps its address, and goes to the item: %s', async (_, page) => {
    const files = { 'l.md': LINK, 'x.md': page };
    const project = await asOneItem(files);
    expect(await compiled(project)).toEqual(files);
    const [item] = await itemsOf(project, 'x.md');
    const editing = await readForEditing(await openInMemory(project.dir, project.files));
    const [holder] = await itemsOf(project, 'l.md');
    const [paragraph] = readParagraphs(
      editing.project,
      await editing.documents.promises.text(holder!.id),
    );
    expect(paragraph!.text[1]).toMatchObject({ link: { kind: 'document', id: item!.id } });
  });

  it('keeps its address in an edit that comes with other text there', async () => {
    const project = await asOneItem({ 'l.md': LINK, 'x.md': PAGE });
    const now = {
      'l.md': 'See [a](x.md), and [b](x.md).\n',
      'x.md': PAGE.replace('Intro.', 'Another.'),
    };
    expect(await again(project, now)).toMatchObject({ leftOut: [], files: now });
  });
});
