import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blank, compiled, fromFolder, ingested } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** Elements that stand on lines of their own. */
const ALONE = [
  '<Foo\n  a={`\n    x\n  y`}\n/>',
  '<Foo\n  a={`\n    x\n\n  # y`}\n/>',
  '<Foo\n  a="b"\n\n  c="d\n\n    # e"\n/>',
  '<Foo\n  a="{ > }"\n  b=\'"{\'\n  c={"}"}\n/>',
  '<Foo a={"}>"} b={\'*x* _y_\'} />',
  '<Foo\n  /* a > b */\n  c={/* } > */ 1} // d > e\n/>',
  '<Tabs>\n  <Tab\n    on={() => {\n      go(a > b);\n\n      end();\n    }}\n  />\n</Tabs>',
  '<Foo\n  a={`\n  x`}\n>\n\nWords *in* it.\n\n</Foo>',
  '    <Foo.Bar\n  {...a}\n/>',
  '<Foo\n  a={`\n    x\n  y\n/>',
];

/** Tags over lines in a sentence. */
const IN_WORDS = [
  '<Foo\n  a={`\n    x\n  y`}\n/> and words.',
  'See <Foo\n  a={`\n    x`}\n/> and *more*.',
  'Words above\n<Foo\n  a="b"\n/>',
  'See *the <a\n  href="b">c</a> d*.',
];

/** Other text over lines whose spaces are its own, also in a Markdown file. */
const OTHERS = [
  'See <!-- a\n    x\n  y --> end.',
  'See <a\n  b="\n    x\n  y">c</a> end.',
  'See <a\n  b="\n    x\n  y">c</a> end\n---',
];

/** A heading with a line under it, whose tag goes over lines as MDX reads it. */
const HEADING = 'See <Foo\n  a={`\n    x\n  y`}\n/> end\n---';

/** Elements in a quote. */
const IN_QUOTES = [
  '> <Foo\n>   a={`\n>\n>     x`}\n> />',
  '> One.\n>\n> <Foo\n>   a="b"\n> />\n>\n> Two <Foo\n>   a="b"\n> /> three.',
];

/** An MDX text with a line before each form, and one after them. */
const textOf = (forms: readonly string[], start = '') =>
  `${start}# A\n\n${forms.map((form, at) => `Line ${at}.\n\n${form}\n\n`).join('')}The end.\n`;

const ALL = textOf([...ALONE, ...IN_WORDS, ...IN_QUOTES]);

describe('tags of an MDX file', () => {
  it.each([
    ['a blank project', blank],
    ['the project of a folder', fromFolder],
  ])('come back as they are from %s', async (_, make) => {
    const project = await make({ 'a.mdx': ALL });
    await ingested(project);
    expect(await compiled(project)).toEqual({ 'a.mdx': ALL });
  });

  it('come back as they are from a file with returns', async () => {
    const project = await blank({ 'a.mdx': ALL.replaceAll('\n', '\r\n') });
    await ingested(project);
    expect((await compiled(project))['a.mdx']!.replaceAll('\r\n', '\n')).toBe(ALL);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('stay as they are in %s of an edit beside each', async (_, run) => {
    const project = await blank({ 'a.mdx': ALL });
    await ingested(project);
    const edited = ALL.replaceAll(/^Line (\d+)\./gm, 'Line $1 is new.');
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('take a change to the indent of a string in %s', async (_, run) => {
    const project = await blank({ 'a.mdx': ALL });
    await ingested(project);
    const edited = ALL.replaceAll('  x', '    x');
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a.mdx', [...OTHERS, HEADING]],
    ['a.md', OTHERS],
  ])('take a change to the indent in a comment or a heading of %s', async (file, forms) => {
    const project = await blank({ [file]: textOf(forms) });
    await ingested(project);
    const edited = (await compiled(project))[file]!.replaceAll('  x', '    x');
    const { files, leftOut } = await again(project, { [file]: edited });
    expect(files[file]).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('come in as they are with %s', async (_, run) => {
    const start = "import A from 'a'\n\n";
    const project = await blank({ 'a.mdx': textOf([], start) });
    await ingested(project);
    const edited = textOf([...ALONE, ...IN_WORDS], start);
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it('take the raw markup style that a second ingest gives a format with none', async () => {
    const project = await blank({ 'a.mdx': textOf([]) });
    await ingested(project);
    const edited = textOf([...ALONE, ...IN_WORDS]);
    const { files, leftOut } = await again(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it.each([ALONE[0]!, ALONE[2]!, ALONE[4]!, IN_WORDS[0]!])(
    'stay out of an uncompile with a reason, where the format has no raw markup style: %s',
    async (form) => {
      const was = textOf([]);
      const project = await blank({ 'a.mdx': was });
      await ingested(project);
      const { files, leftOut } = await uncompiled(project, { 'a.mdx': textOf([form]) });
      expect(files['a.mdx']).toBe(was);
      const why = expect.stringContaining('has no raw markup style');
      // The new line above the tag stays out with it.
      expect(leftOut).toEqual([why, why]);
    },
  );

  it('are text where one line holds only words, with no raw markup style', async () => {
    const project = await blank({ 'a.mdx': textOf([]) });
    await ingested(project);
    const edited = textOf(['<Foo a={{ b: 1 }} />']);
    const { files, leftOut } = await uncompiled(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });
});
