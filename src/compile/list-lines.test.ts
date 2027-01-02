import { describe, expect, it } from 'vite-plus/test';
import { again, SECTION_GAPS, taken } from '../../test/ingest-again.ts';
import { compiled, fromFolder, titledTexts } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { CompileFormat } from './compile-format.ts';
import { withListLines } from './list-lines.ts';

const COMMANDS = [
  { command: 'item ingest', run: again },
  { command: 'project uncompile', run: uncompiled },
];

/** Each command in a project with each thing between its sections. */
const RUNS = COMMANDS.flatMap((each) => SECTION_GAPS.map((gap) => ({ ...each, ...gap })));

/** A file with a list between two paragraphs. */
const around = (list: string) => `One.\n\n${list}\n\nTwo.\n`;

describe.each(RUNS)('$command, with $gap between sections: a list whose marks change', (each) => {
  const { run, make } = each;

  it.each([
    ['the last bullets become numbers', '* a\n* b\n* c', '* a\n1. b\n2. c'],
    ['the first bullet becomes a number', '* a\n* b\n* c', '1. a\n* b\n* c'],
    ['a bullet in the middle becomes a number', '* a\n* b\n* c', '* a\n1. b\n* c'],
    ['the last numbers become bullets', '1. a\n2. b\n3. c', '1. a\n* b\n* c'],
    ['two lists become one', '1. a\n* b\n* c', '* a\n* b\n* c'],
    ['bullets with empty lines become numbers', '* a\n\n* b', '1. a\n\n2. b'],
    ['numbers with empty lines become bullets', '1. a\n\n2. b', '* a\n\n* b'],
  ])('compiles with the lines of the file where %s', async (_, was, now) => {
    const project = await taken({ 'a.md': around(was) }, undefined, make);
    await run(project, { 'a.md': around(was) });
    const { files, leftOut } = await run(project, { 'a.md': around(now) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': around(now) }, leftOut: [] });
    expect(await again(project)).toMatchObject({ files, leftOut: [], changedItems: 0 });
  });
});

describe.each(COMMANDS)('$command: a list whose style ends in a line break', ({ run }) => {
  it.each([
    ['before the next section', '\n\n### Two\n\nWords.\n'],
    ['at the end of the file', '\n'],
  ])('keeps the lines after it where its marks change, %s', async (_, end) => {
    const project = await taken({ 'a.md': `One.\n\n* a\n* b${end}` }, undefined, fromFolder);
    for (const list of ['* a\n1. b', '* a\n* b', '* a\n1. b', '1. a\n2. b', '* x\n1. a', '* x']) {
      const now = `One.\n\n${list}${end}`;
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    }
  });

  it('keeps an empty line that the file has between two lists', async () => {
    const project = await taken({ 'a.md': around('* a\n* b\n* c\n* d') }, undefined, fromFolder);
    const now = around('* a\n\n1. b\n2. c\n* d');
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
  });

  it.each([
    [
      'after a paragraph',
      '# A\n\nOne.\n\n# B\n\nTwo.\n',
      '# A\n\nOne.\n\n* a\n* b\n\n# B\n\nTwo.\n',
    ],
    ['alone', '# A\n\n# B\n\nTwo.\n', '# A\n\n1. a\n2. b\n\n# B\n\nTwo.\n'],
  ])(
    'has one empty line after it at the end of a section with a title, %s',
    async (_, was, now) => {
      const project = await taken({ 'a.md': was }, titledTexts, fromFolder);
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
      expect(await again(project)).toMatchObject({ files, changedItems: 0, writtenOtherwise: [] });
    },
  );

  it.each([
    ['numbers', '1. a\n2. b\n\n1. c\n2. d', '1. a\n2. b\n\n3. c\n4. d'],
    ['bullets', '* a\n* b\n\n* c\n* d\n\n* e', '* a\n* b\n\n* c\n* d\n\n* e'],
  ])('keeps the items of two new lists side by side: %s', async (_, lists, written) => {
    const project = await taken({ 'a.md': 'One.\n\nTwo.\n' }, undefined, fromFolder);
    const { files, leftOut } = await run(project, { 'a.md': around(lists) });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': around(written) }, leftOut: [] });
  });
});

describe('a new file whose last list stands right above its footnotes', () => {
  const notes = '[^cf1]: n\n';

  it.each(
    SECTION_GAPS.flatMap(({ gap, make }) =>
      ['* a\n* b', '1. a\n2. b', '* a\n\n* b', '* a\n    * b', '* a\n\n1. b'].map(
        (list) => [gap, list, make] as const,
      ),
    ),
  )('compiles with its lines, with %s between sections: %j', async (gap, list, make) => {
    // Two lists of one item have no line between them where no style writes one.
    const own = gap === 'a single return' ? list : list.replace('* a\n\n1. b', '* a\n1. b');
    const file = { 'a.md': `One[^cf1].\n\n${own}\n\n${notes}` };
    const project = await taken(file, undefined, make);
    expect(await compiled(project)).toEqual(file);
    expect(await again(project)).toMatchObject({ changedItems: 0, writtenOtherwise: [] });
  });

  it('comes in so in a change too', async () => {
    const project = await taken({ 'a.md': `One[^cf1].\n\n${notes}` }, undefined, fromFolder);
    const now = { 'a.md': `One[^cf1].\n\n* a\n* b\n\n${notes}` };
    expect(await again(project, now)).toMatchObject({ files: now, leftOut: [] });
  });
});

/** A tight item of a list, in a style or in none. */
const item = (style: string | undefined, ordered = false): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  text: [{ text: 'a' }],
  list: { ordered, level: 0 },
  spaceAfter: 0,
});

describe('withListLines', () => {
  const roles = {
    ...styleRoles({ styles: [] }),
    bullet: 'Bullet List',
    numbered: 'Numbered List',
  };
  const styles: CompileFormat['styles'] = new Map(
    ['Bullet List', 'Own List'].map((name) => [
      name,
      {
        prefix: '',
        suffix: '\n',
        paraPrefix: '',
        deleteText: false,
        paragraphOnly: false,
        rawMarkup: false,
      },
    ]),
  );
  const listed = (paragraphs: WrittenParagraph[]) =>
    withListLines(
      paragraphs,
      new Map(),
      roles,
      () => ({ before: 0, after: 0 }),
      styles,
      () => 12,
      0,
    );

  it('takes the style off a list whose style writes a line between two tight items', () => {
    const plain = { ...item(undefined), spaceBefore: 0 };
    expect(listed([item('Bullet List'), item(undefined)])).toEqual([plain, plain]);
  });

  it.each([
    ['a list with an item in a style of its own', [item('Own List'), item(undefined)]],
    [
      'two lists of other kinds, which the file says nothing of',
      [item('Bullet List'), item(undefined, true)],
    ],
    ['a list in one style', [item('Bullet List'), item('Bullet List')]],
    [
      'a cell of a table',
      [{ ...item('Bullet List'), cell: { table: 0, row: 0, column: 0, part: 0 } }, item(undefined)],
    ],
  ])('leaves %s as it was', (_, paragraphs) => {
    expect(listed(paragraphs)).toBe(paragraphs);
  });
});

const LIST = '* a\n* b';

/** A file whose first section holds some blocks. */
const above = (...blocks: string[]) => `# One\n\n${blocks.join('\n\n')}\n\n# Two\n\nEnd.\n`;

describe.each(RUNS)('$command, with $gap between sections: a new list', ({ run, make }) => {
  it.each([
    ['HTML', '<div>\nx\n</div>'],
    ['a hard line break', 'one  \ntwo'],
    ['an image', '![i](https://example.com/i.png)'],
  ])('keeps the empty line above a heading, after %s', async (_, block) => {
    const project = await taken({ 'a.md': above(block) }, undefined, make);
    const now = above(block, LIST);
    const { files, leftOut } = await run(project, { 'a.md': now });
    expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
    expect(await again(project)).toMatchObject({ files, changedItems: 0, writtenOtherwise: [] });
  });
});

describe.each(COMMANDS)(
  '$command: two new lists, with a single return between sections',
  (each) => {
    it.each([
      ['bullets', '* a\n* b\n\n1. a\n2. b'],
      ['numbers', '1. a\n2. b\n\n* a\n* b'],
    ])('keeps the empty line before a list of the other kind, after %s', async (_, lists) => {
      const project = await taken({ 'a.md': 'One.\n\nTwo.\n' }, undefined, fromFolder);
      const { files, leftOut } = await each.run(project, { 'a.md': around(lists) });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': around(lists) }, leftOut: [] });
    });
  },
);
