import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blank, compiled, ingested, ROOT } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { folderStyle } from '../markdown/folder-style.ts';

/** Each kind of block that can stand right above a heading. */
const BLOCKS = new Map([
  ['text', 'Text.'],
  ['a hard line break', 'One  \ntwo.'],
  ['a table', '| a | b |\n| :----- | :----- |\n| c | d |'],
  ['bullets', '* a\n* b'],
  ['numbers', '1. a\n2. b'],
  ['a list in a list', '* a\n    * b'],
  ['a list of bullets and numbers', '* a\n1. b'],
  ['a quote', '> q'],
  ['a quote of two paragraphs', '> q\n> \n> r'],
  ['code', '```\nc\n```'],
  ['HTML', '<div>\nx\n</div>'],
  ['an image', '![i](https://example.com/i.png)'],
  ['two lists', '* a\n* b\n\n1. a\n2. b'],
  ['text after a list', '* a\n* b\n\nText.'],
  ['text after a quote', '> q\n\nText.'],
]);
const KINDS = [...BLOCKS.keys()];

/** A file whose first section ends in a block. */
const page = (kind: string): string => `# One\n\n${BLOCKS.get(kind)}\n\n# Two\n\nEnd.\n`;

/** A blank project that compiles in the style of its folder's files, as each one with a `.grimspec`. */
async function withGrimspec(texts: Record<string, string>): Promise<Blank> {
  const held = await blank(texts);
  return { ...held, style: await folderStyle(held.files.promises, ROOT) };
}

/**
 * What the compile writes after a block, in place of the one empty line that the file has. A `.scriv`
 * alone has no way to write one empty line between a table and the next section, as Scrivener.
 */
const OTHERWISE: Record<string, Record<string, string>> = {
  'a .scriv alone': { 'a table': '\n\n\n# Two' },
  'a project with a .grimspec': {},
};

describe.each([
  { project: 'a .scriv alone', make: blank },
  { project: 'a project with a .grimspec', make: withGrimspec },
])('the first file of $project, with a block above a heading', ({ project, make }) => {
  const written = (kind: string) =>
    page(kind).replace('\n\n# Two', OTHERWISE[project]![kind] ?? '\n\n# Two');

  it.each(KINDS)('comes back, and again after a second ingest: %s', async (kind) => {
    const held = await make({ 'a.md': page(kind) });
    const { classification } = await ingested(held);
    const files = { 'a.md': written(kind) };
    expect(await compiled(held)).toEqual(files);
    const isOther = written(kind) !== page(kind);
    expect(classification.files.flatMap(({ otherwise = [] }) => otherwise).length > 0).toBe(
      isOther,
    );
    const second = await again(held);
    expect(second).toMatchObject({ files, changedItems: 0, newItems: 0, leftOut: [] });
    expect(second.writtenOtherwise.length > 0).toBe(isOther);
  });
});
