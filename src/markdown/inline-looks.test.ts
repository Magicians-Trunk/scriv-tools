/** Bold, italic, struck and code text that comes in by the rules as text in its styles. */
import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import {
  compiled,
  converting,
  escaping,
  fromFolder,
  ingested,
  modelOf,
} from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { flatten } from '../project/project.ts';

/** The text of the last paragraph with words in the project, by its looks. */
async function piecesIn(project: Blank) {
  const model = await modelOf(project, 'GitHub');
  const texts = await Promise.all(
    flatten(model.project.binder).map(({ id }) => model.documents.promises.text(id)),
  );
  return texts
    .flatMap((text) => readParagraphs(model.project, text))
    .findLast(({ text }) => text.length > 0)!
    .text.map(({ text, style, bold }) => ({
      text,
      ...(style ? { style } : {}),
      ...(bold ? { bold } : {}),
    }));
}

/** Takes a file in, and compiles it. */
async function trip(markdown: string, style?: MarkdownStyle) {
  const made = await fromFolder({ 'a.md': `# T\n\n${markdown}\n` });
  const project = style ? { ...made, style } : made;
  const { classification } = await ingested(project);
  const { constructs, otherwise } = classification.files[0]!;
  const raw = constructs.filter((construct) => construct.style.by === 'raw');
  return { project, raw, otherwise, written: (await compiled(project))['a.md']! };
}

/** A project whose compile writes the marks of a look around code too, as a `.grimspec` has it. */
async function around(markdown: string) {
  return await trip(markdown, { looksAroundCode: true, listMark: '-' });
}

describe('code in text in a look', () => {
  it.each([
    ['code in bold text', 'Use **the `x` flag** now.'],
    ['the name that starts a list item', '- **`name`:** text\n- **`b`** and **`c`**\n- **d**: `e`'],
    ['code alone', '**`x`**'],
    ['code in italic text', 'Use *the `x` flag* now.'],
    ['code in struck text', 'Use ~~the `x` flag~~ now.'],
    ['code in bold and italic text', '***the `x` flag***, ***`y`***'],
    ['code in both in bold text', 'a **b *`x`* c** d, *e **`f`***'],
    ['bold and struck text', '**~~a `x`~~** b'],
    ['struck code at the end of bold text', '**b ~~`x`~~** c'],
    ['a link with code in it', '- **[`n`](https://a.example):** t\n- **[`o`](https://a.example)**'],
    [
      'a link beside code',
      '**see [d](https://a.example) `x`** and **[a `b` c](https://a.example) d**',
    ],
    ['a cell', '| a |\n| :----- |\n| **`x`** b |'],
    ['a quote', '> **the `x`** flag'],
    ['italics in bold text', 'Use **a *b*, c** and *d **e***.'],
  ])('comes back as it was, as formatting: %s', async (_, text) => {
    const { project, raw, otherwise, written } = await around(text);
    expect(raw).toEqual([]);
    expect(otherwise).toBeUndefined();
    expect(written).toBe(`# T\n\n${text}\n`);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('is bold itself in the project, with the white space beside it', async () => {
    const { project } = await around('Use **the `x` flag** now.');
    expect(await piecesIn(project)).toEqual([
      { text: 'Use ' },
      { text: 'the', style: 'Strong' },
      { text: ' ', bold: true },
      { text: 'x', style: 'Code Span', bold: true },
      { text: ' ', bold: true },
      { text: 'flag', style: 'Strong' },
      { text: ' now.' },
    ]);
  });

  it('compiles as Scrivener does without the setting, with marks that a reader reads', async () => {
    const { project } = await around('Use **the `x` flag** now, **`y`:** z.');
    const { style: _, ...alone } = project;
    expect((await compiled(alone))['a.md']).toBe(
      '# T\n\nUse **the** `x` **flag** now, `y`**:** z.\n',
    );
  });

  it.each([
    ['Use `x` now.', '`x`', '**`x`**'],
    ['Use **`x`** now.', '**`x`**', '`x`'],
    ['Use **the** `x` flag.', '**the** `x`', '**the `x`**'],
    ['Use **the `x`** flag.', '**the `x`**', '**the** `x`'],
    ['- **`name`:** text', 'name', 'other'],
    ['- **`name`:** text', '**`name`:**', '**`name`**:'],
    ['Use `x` now.', '`x`', '*`x`*'],
    ['| a |\n| :----- |\n| x |', '| x |', '| **`x`** b |'],
    ['Use `x` now.', '`x`', '~~`x`~~'],
    ['Use **the `x` flag** now.', 'flag', 'new `y`'],
  ])('takes an edit of %j from the compiled file: %j to %j', async (text, from, to) => {
    const { project, written } = await around(text);
    const now = written.replace(from, to);
    expect(now).not.toBe(written);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
  });

  it('says where the marks of a whole link go, where an edit puts them inside it', async () => {
    const { project, written } = await around('See [a](https://a.example) b');
    const edited = written.replace('[a]', '[**a**]');
    const { leftOut, files } = await again(project, { 'a.md': edited });
    expect(leftOut).toEqual([expect.stringContaining('put the marks around the link')]);
    expect(files['a.md']).toBe(written);
    const wrapped = written.replace('[a](https://a.example)', '**[a](https://a.example)**');
    expect(await again(project, { 'a.md': wrapped })).toMatchObject({
      leftOut: [],
      files: { 'a.md': wrapped },
    });
  });

  it.each([
    ['bold', 'Use **the `x` flag** now.'],
    ['italic', '*`x`*'],
    ['struck', '~~the `x`~~'],
    ['bold in a list', '- **`name`:** text'],
  ])('is raw markup where the marks close before code: %s', async (_, text) => {
    const { raw, written } = await trip(text);
    expect(raw).toEqual([expect.objectContaining({ why: 'codeLook' })]);
    expect(written).toBe(`# T\n\n${text}\n`);
  });

  it.each([
    ['**~~`x`~~** b', '~~**`x`**~~ b'],
    ['[**a**](https://a.example) b', '**[a](https://a.example)** b'],
  ])('names the line whose marks the compile writes in another order: %s', async (text, now) => {
    const { raw, otherwise, written } = await around(text);
    expect(raw).toEqual([]);
    expect(otherwise).toEqual([
      'The compile writes other marks for 1 bold or italic text, the first on line 3.',
    ]);
    expect(written).toBe(`# T\n\n${now}\n`);
  });

  it.each([
    ['Use **the `x` flag** now.'],
    ['***the `x` flag***'],
    ['~~the `x` flag~~'],
    ['**~~a `x`~~** b'],
    ['**see [d](https://a.example) `x`**'],
    ['a **b *`x`* c** d'],
  ])('compiles as it was where the compile converts rich text too: %s', async (text) => {
    const files = { 'a.md': `# T\n\n${text}\n` };
    const project = { ...(await fromFolder(files, converting)), style: { looksAroundCode: true } };
    await ingested(project);
    expect(await compiled(project)).toEqual(files);
  });

  it.each([
    ['***a** b*', '***a*** *b*'],
    ['*b **a***', '*b* ***a***'],
    ['**b *a***', '**b** ***a***'],
    ['**`a ` b** c', undefined],
  ])(
    'writes no mark beside a space where the compile converts rich text: %s',
    async (text, alone) => {
      const files = { 'a.md': `# T\n\n${text}\n` };
      const project = await fromFolder(files, converting);
      await ingested(project);
      expect((await compiled(project))['a.md']).toBe(`# T\n\n${alone ?? text}\n`);
      expect(await compiled({ ...project, style: { looksAroundCode: true } })).toEqual(files);
    },
  );

  it('writes the space at the end of code after the marks around it', async () => {
    const files = { 'a.md': '# T\n\n**b `a `** c\n' };
    const project = { ...(await fromFolder(files, escaping)), style: { looksAroundCode: true } };
    await ingested(project);
    expect((await compiled(project))['a.md']).toContain('**b `a`**  c');
  });

  it('is raw markup in a heading, whose style is bold itself', async () => {
    const { raw, written } = await around('## The **`x`**\n\nEnd.');
    expect(raw).toEqual([expect.objectContaining({ why: 'codeStyle' })]);
    expect(written).toBe('# T\n\n## The **`x`**\n\nEnd.\n');
  });

  it.each(['**`x`**', '*`x`*', '**the `x`**'])(
    'names an edit to %s that the compile can not write',
    async (to) => {
      const { project, written } = await trip('Use `x` now.');
      const { leftOut, files } = await again(project, { 'a.md': written.replace('`x`', to) });
      expect(leftOut).toHaveLength(1);
      expect(files['a.md']).toBe(written);
    },
  );
});

describe('text in more than one look', () => {
  it.each([
    ['italics in bold text', 'Use **a *b* c** now.', 'Use **a** ***b*** **c** now.'],
    ['bold in italic text', 'Use *a **b** c* now.', 'Use *a* ***b*** *c* now.'],
    ['italics that end bold text', '**bold *it***', '**bold** ***it***'],
  ])('comes in with its styles: %s', async (_, text, now) => {
    const { raw, written } = await trip(text);
    expect(raw).toEqual([]);
    expect(written).toBe(`# T\n\n${now}\n`);
  });

  it.each([
    ['a bold heading', '#### **Name**\n\nx'],
    ['bold words in a heading', '#### A **b** c\n\nx'],
    ['struck text', 'a ~~s~~ b'],
    ['a backtick in code', 'a ``x`y`` b'],
    ['spaces in code', 'a `` x `` b'],
    ['a backtick in the code of a heading', '#### ``a`b``\n\nx'],
  ])('comes back as it was: %s', async (_, text) => {
    const { raw, otherwise, written } = await trip(text);
    expect(raw).toEqual([]);
    expect(otherwise).toBeUndefined();
    expect(written).toBe(`# T\n\n${text}\n`);
  });

  it.each([
    ['Use **a *b* c** now.', 'b*', 'bb*'],
    ['#### **Name**\n\nx', 'Name', 'Names'],
    ['a ~~s~~ b', 's~~', 'ss~~'],
    ['a ``x`y`` b', 'y', 'z'],
    ['~~a\nb~~', 'a b~~', 'a c~~'],
  ])('takes an edit of %j from the compiled file', async (text, from, to) => {
    const { project, written } = await trip(text);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const now = written.replace(from, to);
    expect(now).not.toBe(written);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': now } });
  });
});

describe('a list item with a second paragraph', () => {
  it.each([
    ['bullets', '- a\n\n  more\n- b', '* a\n\n\tmore\n* b'],
    ['numbers', '1. a\n\n   more\n2. b', '1. a\n\n\tmore\n2. b'],
    ['three paragraphs', '* a\n\n  x\n\n  **y** `z`', '* a\n\n\tx\n\n\t**y** `z`'],
    ['a list after it', '- a\n\n  more\n\n  - in\n- b', '* a\n\n\tmore\n\n    * in\n* b'],
    ['a task', '- [ ] a\n\n  more', '* [ ] a\n\n\tmore'],
  ])('comes in as one item with a line break, and takes an edit: %s', async (_, text, now) => {
    const { project, raw, written } = await trip(text);
    expect(raw).toEqual([]);
    expect(written).toBe(`# T\n\n${now}\n`);
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const edited = written.replace(/more|x$/m, 'new');
    const result = await again(project, { 'a.md': edited });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': edited } });
  });

  it.each([
    ['* a\n* b', '* a\n\n\tmore\n* b'],
    ['1. a\n2. b', '1. a\n2. b\n\n\tmore'],
    ['* a\n* b', '* a\n\n\t**more** `x`\n\n\tlast\n* b'],
    ['* a\n\n\tmore\n* b', '* a\n* b'],
  ])('takes a second paragraph from an edit of %j, or loses it: %j', async (text, now) => {
    const { project, written } = await trip(text);
    const edited = written.replace(text, now);
    const result = await again(project, { 'a.md': edited });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': edited } });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('takes a second paragraph that an edit puts in an item of an inner list', async () => {
    const { project, written } = await trip('* a\n    * in\n* b');
    const edited = written.replace('in\n', 'in\n\n        more\n');
    const { leftOut, files } = await again(project, { 'a.md': edited });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toBe(edited.replace('more\n', 'more\n\n'));
  });

  it('says that the compile writes the paragraph one tab in', async () => {
    const { otherwise } = await trip('* a\n\n  more\n* b');
    expect(otherwise).toEqual([
      'The compile writes the mark or the indent of 1 list line otherwise, the first on line 5.',
    ]);
  });

  it('says nothing where the file has the paragraph one tab in', async () => {
    const { otherwise, written } = await trip('* a\n\n\tmore\n* b');
    expect(otherwise).toBeUndefined();
    expect(written).toBe('# T\n\n* a\n\n\tmore\n* b\n');
  });

  it('is raw markup from the hundredth number on, whose text starts past one tab', async () => {
    const items = Array.from({ length: 100 }, (_, at) => `${at + 1}. a`).join('\n');
    const { raw } = await trip(`${items}\n\n     more`);
    expect(raw).toEqual([expect.objectContaining({ kind: 'list', why: 'itemParagraph' })]);
  });
});
