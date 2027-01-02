import { describe, expect, it } from 'vite-plus/test';
import { again, SECTION_GAPS, taken } from '../../test/ingest-again.ts';
import { fromFolder } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** A block of each kind, which ends the first section of a file. */
const BLOCKS = new Map([
  ['text', 'Two.'],
  ['bullets', '* a\n* b'],
  ['numbers', '1. a\n2. b'],
  ['loose bullets', '* a\n\n* b'],
  ['loose numbers', '1. a\n\n2. b'],
  ['a list in a list', '* a\n    * x\n* b'],
  ['a quote', '> q'],
  ['code', '```\nc\n```'],
  ['a table', '| h |\n| :----- |\n| t |'],
]);
const KINDS = [...BLOCKS.keys()];

/** The file whose first section ends in a block. */
const ended = (kind: string) => `# A\n\nOne.\n\n${BLOCKS.get(kind)}\n\n# B\n\nEnd.\n`;

/**
 * The blocks after which the uncompile writes an empty line more than the file has, and names none
 * (#53), by what goes between sections, each with the blocks that it takes the place of.
 */
const UNNAMED: Record<string, Record<string, readonly string[]>> = {
  'an empty line': {
    'loose numbers': ['bullets', 'a list in a list'],
    'loose bullets': ['numbers'],
    'a quote': KINDS,
    code: KINDS,
  },
  'a single return': {},
};

/** Each block that ends the section, with each block that takes its place. */
const TURNS = KINDS.flatMap((was) =>
  KINDS.filter((now) => now !== was).map((now): [string, string] => [was, now]),
);

describe.each(SECTION_GAPS)('the end of a section, with $gap between sections', ({ gap, make }) => {
  const isUnnamed = ([was, now]: [string, string]) => UNNAMED[gap]![now]?.includes(was) === true;

  it.each(TURNS)('an ingest gives the file back or names the line: %s to %s', async (was, now) => {
    const project = await taken({ 'a.md': ended(was) }, undefined, make);
    const { files, leftOut, writtenOtherwise } = await again(project, { 'a.md': ended(now) });
    expect([...leftOut, ...writtenOtherwise].length > 0).toBe(files['a.md'] !== ended(now));
    expect(await again(project)).toMatchObject({ files, changedItems: 0, newItems: 0 });
  });

  it.each(TURNS.filter((turn) => !isUnnamed(turn)))(
    'an uncompile gives the file back or names the line: %s to %s',
    async (was, now) => {
      const project = await taken({ 'a.md': ended(was) }, undefined, make);
      const { files, leftOut, otherwise } = await uncompiled(project, { 'a.md': ended(now) });
      expect([...leftOut, ...otherwise].length > 0).toBe(files['a.md'] !== ended(now));
      expect(await again(project)).toMatchObject({ files, changedItems: 0, newItems: 0 });
    },
  );

  it.each(TURNS.filter(isUnnamed))(
    'an uncompile keeps each word, with empty lines more at the end: %s to %s',
    async (was, now) => {
      const project = await taken({ 'a.md': ended(was) }, undefined, make);
      const { files, leftOut } = await uncompiled(project, { 'a.md': ended(now) });
      expect(leftOut).toEqual([]);
      expect(files['a.md']).not.toBe(ended(now));
      expect(files['a.md']!.replace(/\n+# B/, '\n\n# B')).toBe(ended(now));
    },
  );
});

describe.each([
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
])('$command: a list with an inner list that ends a section', ({ run }) => {
  it('leaves no line of its own where it becomes two blocks', async () => {
    const was = ended('a list in a list');
    const project = await taken({ 'a.md': was }, undefined, fromFolder);
    const now = ended('bullets').replace('* b\n', '* b\n\n> q\n');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});

describe('project uncompile: a list with an inner list that ends a section', () => {
  it('keeps the line break that ended it, where the file has more empty lines there', async () => {
    const project = await taken({ 'a.md': ended('a list in a list') }, undefined, fromFolder);
    const now = ended('a quote').replace('\n\n# B', '\n\n\n# B');
    const { files, leftOut } = await uncompiled(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('can go, with each other word in its place', async () => {
    const project = await taken({ 'a.md': ended('a list in a list') }, undefined, fromFolder);
    const now = '# A\n\nOne.\n\n# B\n\nEnd.\n';
    const { files, leftOut } = await uncompiled(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']!.replace(/\n+# B/, '\n\n# B')).toBe(now);
  });
});

describe('project uncompile: a table that ends a section, with a single return after it', () => {
  it.each(['text', 'bullets', 'a quote', 'code'])(
    'takes its empty lines with it, where the file has two after %s in its place',
    async (now) => {
      const project = await taken({ 'a.md': ended('a table') }, undefined, fromFolder);
      const text = ended(now).replace('\n\n# B', '\n\n\n# B');
      const { files, leftOut } = await uncompiled(project, { 'a.md': text });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': text }, leftOut: [] });
    },
  );

  it('keeps its empty lines where its words change', async () => {
    const project = await taken({ 'a.md': ended('a table') }, undefined, fromFolder);
    const { files, leftOut } = await uncompiled(project, {
      'a.md': ended('a table').replace('| t |', '| u |'),
    });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toBe(ended('a table').replace('| t |\n', '| u |\n\n'));
  });

  it('can go, with the lines after it as the file has them', async () => {
    const project = await taken({ 'a.md': ended('a table') }, undefined, fromFolder);
    const text = '# A\n\nOne.\n\n# B\n\nEnd.\n';
    const { files, leftOut } = await uncompiled(project, { 'a.md': text });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': text }, leftOut: [] });
  });
});
