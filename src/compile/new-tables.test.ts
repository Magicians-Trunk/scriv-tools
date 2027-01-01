import { describe, expect, it } from 'vite-plus/test';
import { again, taken, withoutAlerts, withoutBoth } from '../../test/ingest-again.ts';
import { compiled, escaping, fromFolder, put } from '../../test/ingested-folder.ts';
import { fileTables, projectTables } from '../../test/table-cells.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

const FILE = 'One.\n\nTwo.\n';
const HEAD = '| a | b |\n| :----- | :----- |';
const TABLE = `${HEAD}\n| c | d |`;
const OLD = '| o | p |\n| :----- | :----- |\n| q | r |';

/** What an ingest says of an empty line more. */
const MORE_LINES = 'The compile writes empty lines more before 1 block';

/** The file with a table between its two paragraphs. */
const between = (table: string) => `One.\n\n${table}\n\nTwo.\n`;

describe.each(COMMANDS)('$command: a new table', ({ run }) => {
  it.each([
    ['columns at the left', TABLE],
    ['a centred column', TABLE.replace(':-----', ':-----:')],
    ['a column at the right', TABLE.replace(':-----', '-----:')],
    [
      'each alignment',
      '| a | b | c |\n| :-----: | -----: | :----- |\n| d | e | f |\n| g | h | i |',
    ],
    ['bold and italic words', `${HEAD}\n| **c** x | *d* |`],
    ['bold italic words', `${HEAD}\n| ***c*** | d |`],
    ['a bold heading', '| **a** | b |\n| :----- | :----- |\n| c | d |'],
    ['a link', `${HEAD}\n| [c](https://example.com) | d |`],
    ['code', `${HEAD}\n| \`c\` | d |`],
    ['an escaped bar', `${HEAD}\n| c \\| x | d |`],
    ['a bar in code', `${HEAD}\n| \`c\\|x\` | d |`],
    ['a bar in code and in bold words beside it', `${HEAD}\n| \`c\\|x\` y | **d \\| e** |`],
    ['an empty cell', `${HEAD}\n|  | d |`],
    ['an empty row', `${HEAD}\n|  |  |`],
    ['an empty heading', '|  |  |\n| :----- | :----- |\n| c | d |'],
    ['one column', '| a |\n| :----- |\n| c |'],
    ['another table after it', `${TABLE}\n\n${OLD}`],
    ['two more tables after it', `${TABLE}\n\n${OLD}\n\n${TABLE.replace('a', 'x')}`],
    ['a caption', `${TABLE}\n[Cap]`],
  ])('comes in with %s, and compiles back to the file', async (_, table) => {
    const project = await taken({ 'a.md': FILE });
    const now = between(table);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    // Markdown reads a line right under a table as a row of it.
    expect(await projectTables(project)).toEqual(fileTables(now.replace('\n[Cap]', '')));
  });

  it('takes later edits of a table that holds a bar in code', async () => {
    const table = `${HEAD}\n| \`c\\|x\` | d |`;
    const project = await taken({ 'a.md': between(OLD) });
    await run(project, { 'a.md': between(table) });
    const now = between(table.replace('| d |', '| `e\\|f` |').replace('One.', 'Won.'));
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('takes edits of a file whose table with a bar in code has other dashes', async () => {
    const table = '| A | B |\n| --- | :-: |\n| `c\\|x` | d |';
    const written = table.replace('| --- | :-: |', '| :----- | :-----: |');
    const project = await taken({ 'a.md': between(table) });
    expect(await compiled(project)).toEqual({ 'a.md': between(written) });
    const edit = (rows: string) => between(rows.replace('| d |', '| e |'));
    const { files, leftOut } = await run(project, { 'a.md': edit(table) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': edit(written) }, leftOut: [] });
  });

  it('stays as typed with no body, which the compile writes in another form', async () => {
    const file = between(HEAD);
    expect(await compiled(await taken({ 'a.md': file }))).toEqual({ 'a.md': file });
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await run(project, { 'a.md': file });
    expect({ files, reasons: leftOut.length }).toEqual({ files: { 'a.md': FILE }, reasons: 1 });
  });

  it.each([
    ['dashes alone', TABLE.replaceAll(':-----', '---'), TABLE],
    ['short alignments', TABLE.replace(':-----', ':-:'), TABLE.replace(':-----', ':-----:')],
    ['no spaces', '|a|b|\n|---|--:|\n|c|d|', '| a | b |\n| :----- | -----: |\n| c | d |'],
    ['no outer bars', 'a | b\n--- | ---\nc | d', TABLE],
    ['lined up bars', '| a    | b |\n| ---- | - |\n| c    | d |', TABLE],
    ['a row short of cells', `${HEAD}\n| c |`, `${HEAD}\n| c |  |`],
    [
      'a row short of cells, after a table',
      `${OLD}\n\n${HEAD}\n| c |`,
      `${OLD}\n\n${HEAD}\n| c |  |`,
    ],
    [
      'dashes alone, after a table',
      `${OLD}\n\n${TABLE.replaceAll(':-----', '---')}`,
      `${OLD}\n\n${TABLE}`,
    ],
    ['no empty line before it', `words\n${TABLE}`, `words\n\n${TABLE}`],
    ['struck words', `${HEAD}\n| ~~c~~ | d |`, `${HEAD}\n| ~~c~~ | d |`],
  ])('comes in with %s, in the form that the compile writes', async (_, table, written) => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await run(project, { 'a.md': between(table) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': between(written) }, leftOut: [] });
    expect(await projectTables(project)).toEqual(fileTables(between(table)));
    await put(project, { 'a.md': between(table) });
    expect(await run(project)).toMatchObject({ leftOut: [], changedItems: 0, files });
  });

  it.each([
    ['at the start', FILE, `${TABLE}\n\n${FILE}`],
    ['at the end', FILE, `${FILE}\n${TABLE}\n`],
    ['in the place of the whole text', FILE, `${TABLE}\n`],
    ['in the place of a paragraph', 'One.\n\nX.\n\nTwo.\n', between(TABLE)],
    ['after code', '```\na\n```\n\nTwo.\n', `\`\`\`\na\n\`\`\`\n\n${TABLE}\n\nTwo.\n`],
    ['after another table', between(OLD), between(`${OLD}\n\n${TABLE}`)],
    ['before another table', between(OLD), between(`${TABLE}\n\n${OLD}`)],
    [
      'before another table, with an empty last cell',
      between(OLD),
      between(`${TABLE.replace('d', '')}\n\n${OLD}`),
    ],
    [
      'before a table with an empty first cell',
      between(OLD.replace('o', '')),
      between(`${TABLE}\n\n${OLD.replace('o', '')}`),
    ],
    ['before a paragraph that comes at the end', `One.\n\n${OLD}\n`, between(OLD)],
  ])('comes in %s', async (_, was, now) => {
    const project = await taken({ 'a.md': was });
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await projectTables(project)).toEqual(fileTables(now));
  });

  it.each([
    ['bold code', `${HEAD}\n| **\`c\`** | d |`, 'give that text one of them'],
    ['code in bold italics', `${HEAD}\n| ***\`c\`*** | d |`, 'give that text one of them'],
    ['italics in part of bold', `${HEAD}\n| **c *e*** | d |`, 'give that text one of them'],
    ['a row with too many cells', `${HEAD}\n| c | d | e |`, 'take the extra cells away'],
    ['a list around it', '* x\n\n    | a |\n    | --- |\n    | c |', 'before or after the list'],
    ['a quote around it', '> | a |\n> | --- |\n> | c |', 'before or after the quote'],
  ])('stays out with what to do: %s', async (_, table, advice) => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await run(project, { 'a.md': between(table) });
    expect(files).toEqual({ 'a.md': FILE });
    expect([...new Set(leftOut)]).toEqual([expect.stringContaining(advice)]);
    expect(leftOut.join()).not.toMatch(/compiles to other text|Prefix/);
  });

  it.each(['c<br>e', '***c***<br>e'])('comes in with a line break in a cell: %s', async (cell) => {
    const project = await taken({ 'a.md': FILE });
    const now = between(`${HEAD}\n| ${cell} | d |`);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('stays out with bold italic words where no style of the format writes their marks', async () => {
    const project = await taken({ 'a.md': FILE }, withoutBoth);
    const { files, leftOut } = await run(project, { 'a.md': between(`${HEAD}\n| ***c*** | d |`) });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).toEqual([expect.stringContaining('give that text one of them')]);
  });

  it('stays out with struck words where the format writes no marks for them', async () => {
    const project = await taken({ 'a.md': FILE }, withoutAlerts);
    const { files, leftOut } = await run(project, { 'a.md': between(`${HEAD}\n| ~~c~~ | d |`) });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).toEqual([expect.stringContaining('take the tildes away')]);
  });

  it.each([
    ['one column', ':-----:', OLD.replace(':-----', ':-----:')],
    ['each column', '-----:', OLD.replaceAll(':-----', '-----:')],
  ])('takes in a new alignment of %s of an old table: %s', async (_, side, table) => {
    const project = await taken({ 'a.md': between(OLD) });
    const { files, leftOut } = await run(project, { 'a.md': between(table) });
    expect(table).toContain(side);
    expect({ files, leftOut }).toEqual({ files: { 'a.md': between(table) }, leftOut: [] });
    expect(await projectTables(project)).toEqual(fileTables(table));
    const back = await run(project, { 'a.md': between(OLD) });
    expect(back).toMatchObject({ files: { 'a.md': between(OLD) }, leftOut: [] });
  });

  it.each([
    ['a short row', `${HEAD}\n| c |`],
    ['dashes alone', '| a | b |\n| --- | --- |\n| c |  |'],
  ])('comes in between a table and a heading, with %s', async (_, table) => {
    const rest = '### Two\n\n* x\n* y\n';
    const project = await blocksTaken(`${OLD}\n\n${rest}`, SPACINGS['spaced, rich']);
    const now = (made: string) => `${OLD}\n\n${made}\n\n${rest}`;
    const { files, leftOut } = await run(project, { 'a.md': now(table) });
    const written = now(`${HEAD}\n| c |  |`);
    expect({ files, leftOut }).toEqual({ files: { 'a.md': written }, leftOut: [] });
  });

  it.each([
    ['a short row', `${HEAD}\n| c |`],
    ['dashes alone', '| a | b |\n| --- | --- |\n| c |  |'],
  ])(
    'comes in between a table and a heading that a single return parts, with an empty line more: %s',
    async (_, table) => {
      const rest = '### Two\n\n* x\n* y\n';
      const project = await blocksTaken(`${OLD}\n\n${rest}`, SPACINGS['spaced, rich'], fromFolder);
      const now = `${OLD}\n\n${table}\n\n${rest}`;
      const result = await run(project, { 'a.md': now });
      const written = `${OLD}\n\n${HEAD}\n| c |  |\n\n\n${rest}`;
      expect(result).toMatchObject({ files: { 'a.md': written }, leftOut: [] });
      const same = await again(project);
      expect(same).toMatchObject({ files: result.files, leftOut: [], changedItems: 0 });
      expect(same.writtenOtherwise).toEqual([expect.stringContaining(MORE_LINES)]);
    },
  );

  it.each([
    ['after the last paragraph', 'One.\n\n', 'One.\n\n'],
    ['after the last paragraph, which goes', `One.\n\n${TABLE}\n\nWords.\n\n`, 'One.\n\n'],
  ])(
    'stays apart from the next section where it comes last before a single return: %s',
    async (_, was, before) => {
      const rest = '### Two\n\nx\n';
      const project = await taken({ 'a.md': was + rest }, undefined, fromFolder);
      expect(await compiled(project)).toEqual({ 'a.md': was + rest });
      const now = `${before}${TABLE}\n\n${rest}`;
      const { files, leftOut } = await run(project, { 'a.md': now });
      const written = `${before}${TABLE}\n\n\n${rest}`;
      expect({ files, leftOut }).toEqual({ files: { 'a.md': written }, leftOut: [] });
      const same = await again(project);
      expect(same).toMatchObject({ files, leftOut: [], changedItems: 0 });
      expect(same.writtenOtherwise).toEqual([expect.stringContaining(MORE_LINES)]);
    },
  );

  it('comes in last before a single return as it stands where the compile sets tables apart', async () => {
    const rest = '### Two\n\nx\n';
    const made = await taken({ 'a.md': `One.\n\n${rest}` }, undefined, fromFolder);
    const project = { ...made, style: { tablesApart: true } };
    const now = `One.\n\n${TABLE}\n\n${rest}`;
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await again(project)).toMatchObject({ files, changedItems: 0, writtenOtherwise: [] });
  });

  it('takes in a new centred column of an old table', async () => {
    const project = await taken({ 'a.md': between(OLD) });
    const now = between('| o | p | s |\n| :----- | :----- | :-----: |\n| q | r | t |');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it('says nothing of an old table whose alignment row has other dashes', async () => {
    const project = await taken({ 'a.md': between(OLD) });
    const files = await compiled(project);
    const now = between(OLD.replaceAll(':-----', '---'));
    expect(await run(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      changedItems: 0,
      files,
    });
  });

  it('takes new words into a table whose last cell is empty', async () => {
    const project = await taken({ 'a.md': between(`${HEAD}\n| q |  |`) });
    const now = between(`${HEAD}\n| new |  |`);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await projectTables(project)).toEqual(fileTables(now));
  });
});

describe('a new footnote in a table cell', () => {
  const now = `${between(`${HEAD}\n| c[^n] | d |`)}\n[^n]: hi\n`;

  it('comes in with an uncompile', async () => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await uncompiled(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']!.trimEnd()).toBe(`${between(`${HEAD}\n| c[^cf1] | d |`)}\n\n[^cf1]: hi`);
  });

  it('stays out of an ingest, which names it', async () => {
    const project = await taken({ 'a.md': FILE });
    const { files, leftOut } = await again(project, { 'a.md': now });
    expect(files).toEqual({ 'a.md': FILE });
    expect(leftOut).toEqual([expect.stringContaining('the file adds this one: "[^n]: hi"')]);
  });
});

describe('a new footnote beside a quote', () => {
  it('comes in with an uncompile', async () => {
    const project = await taken({ 'a.md': FILE });
    const now = 'One.\n\nNew[^n].\n\n> quote\n\nTwo.\n\n[^n]: hi\n';
    const { files, leftOut } = await uncompiled(project, { 'a.md': now });
    expect(leftOut).toEqual([]);
    expect(files['a.md']).toContain('New[^cf1].');
    expect(files['a.md']).toContain('[^cf1]: hi');
  });
});

describe.each(COMMANDS)('$command: a list that turns into one of the other kind', ({ run }) => {
  it.each([
    ['bullets to numbers', '* a\n* b\n* c', '1. a\n2. b\n3. c'],
    ['numbers to bullets', '1. a\n2. b\n3. c', '* a\n* b\n* c'],
    ['bullets around a list', '* a\n    * c\n* b', '1. a\n    * c\n2. b'],
    ['bullets to numbers with empty lines', '* a\n* b', '1. a\n\n2. b'],
    ['bullets with empty lines', '* a\n\n* b', '1. a\n\n2. b'],
    ['numbers with empty lines', '1. a\n\n2. b', '* a\n\n* b'],
    ['bullets with other words', '* a\n* b', '1. a\n2. b now'],
    ['the last items', '* a\n* b\n* c', '* a\n1. b\n2. c'],
    ['the last item of numbers', '1. a\n2. b\n3. c', '1. a\n2. b\n* c'],
  ])('comes in: %s', async (_, was, now) => {
    const project = await taken({ 'a.md': between(was) });
    const { files, leftOut } = await run(project, { 'a.md': between(now) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': between(now) }, leftOut: [] });
    const back = await run(project, { 'a.md': between(was) });
    expect(back).toMatchObject({ files: { 'a.md': between(was) }, leftOut: [] });
  });

  it('comes in with an empty line more where the style of a list ends in a break: the last items', async () => {
    const project = await taken({ 'a.md': between('* a\n* b\n* c') }, undefined, fromFolder);
    const { files, leftOut } = await run(project, { 'a.md': between('* a\n1. b\n2. c') });
    const written = between('* a\n\n1. b\n2. c');
    expect({ files, leftOut }).toEqual({ files: { 'a.md': written }, leftOut: [] });
    const same = await again(project);
    expect(same).toMatchObject({ files, leftOut: [], changedItems: 0 });
    expect(same.writtenOtherwise).toEqual([expect.stringContaining(MORE_LINES)]);
  });

  it.each([
    ['bullets with empty lines', '* a\n\n* b', '1. a\n\n2. b'],
    ['numbers with empty lines', '1. a\n\n2. b', '* a\n\n* b'],
  ])('stays out by name where the style of a list ends in a break: %s', async (_, was, now) => {
    const project = await taken({ 'a.md': between(was) }, undefined, fromFolder);
    const { files, leftOut, changedItems } = await run(project, { 'a.md': between(now) });
    expect({ files, changedItems }).toEqual({ files: { 'a.md': between(was) }, changedItems: 0 });
    expect(leftOut).toEqual([expect.stringContaining('compiles to other text')]);
  });
});

describe('a new table with HTML in a cell', () => {
  const CELLS = ['<b>c</b>', '***c***<br>e'];

  it.each(CELLS)('comes in by an ingest, which gives the format the style: %s', async (cell) => {
    const project = await taken({ 'a.md': FILE }, escaping);
    const now = between(`${HEAD}\n| ${cell} | d |`);
    const { files, leftOut } = await again(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it.each([
    [CELLS[0]!, 'take the HTML tags away'],
    [CELLS[1]!, 'write the cell on one line'],
  ])(
    'stays out of an uncompile, where the format has no style for it: %s',
    async (cell, advice) => {
      const project = await taken({ 'a.md': FILE }, escaping);
      const { files, leftOut } = await uncompiled(project, {
        'a.md': between(`${HEAD}\n| ${cell} | d |`),
      });
      expect(files).toEqual({ 'a.md': FILE });
      expect(leftOut).toEqual([expect.stringContaining(advice)]);
      expect(leftOut.join()).not.toContain('give that text one of them');
    },
  );

  it('comes in by an uncompile where the format has the style', async () => {
    const project = await taken({ 'a.md': 'One<br>x.\n\nTwo.\n' });
    const now = `One<br>x.\n\n${HEAD}\n| <b>c</b> | d |\n\nTwo.\n`;
    const { files, leftOut } = await uncompiled(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });
});
