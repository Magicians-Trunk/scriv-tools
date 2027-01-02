import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { blocksTaken, SPACING_NAMES, SPACINGS } from '../../test/random-blocks.ts';
import { fileTables, projectTables } from '../../test/table-cells.ts';
import { compiled, fromFolder, inUse } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const TABLE = '| a | b |\n| :----- | :----- |\n| c | d |';
const OLD = '| o | p |\n| :----- | :----- |\n| q | r |';

/** The blocks that a table takes the place of. */
const BLOCKS = [
  ['a paragraph', 'X.'],
  ['a paragraph that holds the words of a cell', 'c'],
  ['code', '```\nx\n```'],
  ['another table', OLD],
] as const;

/** Blocks whose place holds the empty lines that a table takes only where blocks are set apart. */
const APART = [
  ['a quote', '> x'],
  ['two paragraphs', 'X.\n\nY.'],
] as const;

describe.each(COMMANDS)('$command: a table in the place of a block', ({ run }) => {
  it.each([
    ...SPACING_NAMES.flatMap((spacing) => BLOCKS.map((block) => [...block, spacing] as const)),
    ...(['spaced, typed', 'unspaced, typed', 'unspaced, rich'] as const).flatMap((spacing) =>
      APART.map((block) => [...block, spacing] as const),
    ),
    // With the conversion of rich text, a heading of a style is raw markup, which no table takes the place of.
    ...(['spaced, typed', 'unspaced, typed'] as const).map(
      (spacing) => ['a heading', '### H', spacing] as const,
    ),
  ])('keeps its cells together in the place of %s: %s, %s', async (_, block, spacing) => {
    const project = await blocksTaken(`One.\n\n${block}\n\nTwo.\n`, SPACINGS[spacing], inUse);
    const was = (await compiled(project))['a.md']!;
    expect(was).toContain(block);
    const now = `One.\n\n${TABLE}\n\n${was.slice(was.indexOf('Two.'))}`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await projectTables(project)).toEqual(fileTables(now));
  });
});

describe.each([
  { command: 'item ingest', run: again, reasons: [] },
  {
    command: 'project uncompile',
    run: uncompiled,
    reasons: [expect.stringContaining('The format writes this separator')],
  },
])('$command: a table in the place of a section', ({ run, reasons }) => {
  it('comes in right below text with no space after it, and a line names the empty line', async () => {
    const spacing = SPACINGS['spaced, typed'];
    const project = await blocksTaken('One.\n\n### H\n\nTwo.\n', spacing, fromFolder);
    expect(await compiled(project)).toEqual({ 'a.md': 'One.  \n### H\n\n\nTwo.' });
    const { files, leftOut } = await run(project, { 'a.md': `One.\n\n${TABLE}\n\nTwo.` });
    expect(files).toEqual({ 'a.md': `One.  \n${TABLE}\n\nTwo.` });
    expect(leftOut).toEqual(reasons);
    expect((await again(project)).writtenOtherwise).toEqual([
      'a.md: The compile leaves out empty lines before 1 block, the first on line 3.',
    ]);
  });
});

describe.each(COMMANDS)('$command: a list in the place of a table and a quote', ({ run }) => {
  it.each(SPACING_NAMES)('keeps its items together: %s', async (spacing) => {
    const project = await blocksTaken(`\`\`\`\nx\n\`\`\`\n\n${OLD}\n\n> s t\n`, SPACINGS[spacing]);
    const was = (await compiled(project))['a.md']!;
    const end = was.endsWith('end') ? '\nend' : '';
    const now = `${was.slice(0, was.indexOf('| o'))}1. o\n2. s\n3. new\n${end}`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']!.trimEnd()).toBe(now.trimEnd());
  });
});

describe.each(COMMANDS)('$command: a paragraph in the place of a table', ({ run }) => {
  it.each(SPACING_NAMES)('keeps the empty lines around it: %s', async (spacing) => {
    const project = await blocksTaken(`One.\n\n${OLD}\n\nTwo.\n`, SPACINGS[spacing]);
    const was = (await compiled(project))['a.md']!;
    const now = was.replace(OLD, 'o');
    expect(now).not.toBe(was);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});
