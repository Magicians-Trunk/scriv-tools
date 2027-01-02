import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blank, compiled, ingested } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** A file with this footnote, in a sentence. */
const withNote = (note: string) => `# A\n\nA[^cf1] b.\n\n[^cf1]: ${note}\n`;

/** Footnotes of an MDX file with a tag over lines, whose string has an indent of its own. */
const TAGS = [
  'See <Foo\n    a={`\n        x\n      y`}\n    /> end.',
  'See <Foo\n    a={`\n        x\n      y`}\n    />',
  '<Foo\n    a={`\n        x\n      y`}\n    /> end.',
  'One.\n\n    <Foo\n      a={`\n        x\n\n      y`}\n    />',
  'One.\n\n    <Foo\n      a={`\n        x\n      y`}\n    />\n\n    Two.',
  'See *the <a\n    href="\n        x">c</a> d*.',
];

describe('a tag over lines in a footnote of an MDX file', () => {
  it.each(TAGS)('comes back as it is: %s', async (note) => {
    const project = await blank({ 'a.mdx': withNote(note) });
    await ingested(project);
    expect(await compiled(project)).toEqual({ 'a.mdx': withNote(note) });
  });

  it.each(
    TAGS.flatMap((note) => [
      ['a second ingest', again, note] as const,
      ['an uncompile', uncompiled, note] as const,
    ]),
  )('takes a change to the indent of its string in %s', async (_, run, note) => {
    const project = await blank({ 'a.mdx': withNote(note) });
    await ingested(project);
    const edited = withNote(note.replace('  x', '    x'));
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
    const next = await again(project, { 'a.mdx': edited });
    expect(next.files['a.mdx']).toBe(edited);
    expect(next.leftOut).toEqual([]);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('takes a change to the words beside the tag in %s', async (_, run) => {
    const project = await blank({ 'a.mdx': withNote(TAGS[0]!) });
    await ingested(project);
    const edited = withNote(TAGS[0]!.replace('See', 'Look at').replace('end', 'the end'));
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('takes another label in %s, and code with the marks of that label stays', async (_, run) => {
    const code = '<Foo\n  a={`\n[^z]\n\n[^z]: x`}\n/>\n\n';
    const was = `${code}${withNote(TAGS[0]!)}`;
    const project = await blank({ 'a.mdx': was });
    await ingested(project);
    expect(await compiled(project)).toEqual({ 'a.mdx': was });
    const edited = withNote(TAGS[0]!.replace('end', 'the end'));
    const texts = { 'a.mdx': code + edited.replaceAll('[^cf1]', '[^z]') };
    const { files, leftOut } = await run(project, texts);
    expect(files['a.mdx']).toBe(code + edited);
    expect(leftOut).toEqual([]);
  });

  it.each([
    ['a second ingest', again],
    ['an uncompile', uncompiled],
  ])('is no footnote in code, so front matter takes its mark in %s', async (_, run) => {
    const rest = '<Foo\n  a={`\n[^z]\n\n[^z]: x`}\n/>\n\n# A\n\nOne.\n';
    const project = await blank({ 'a.mdx': `---\ntitle: A\n---\n\n${rest}` });
    await ingested(project);
    const edited = `---\ntitle: A[^z]\n---\n\n${rest}`;
    const { files, leftOut } = await run(project, { 'a.mdx': edited });
    expect(files['a.mdx']).toBe(edited);
    expect(leftOut).toEqual([]);
  });
});
