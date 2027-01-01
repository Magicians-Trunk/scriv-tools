import { describe, expect, it } from 'vite-plus/test';
import { changedBack } from '../../test/changed-back.ts';
import { again, taken } from '../../test/ingest-again.ts';
import { blank, compiled } from '../../test/ingested-folder.ts';
import { PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { projectTables } from '../../test/table-cells.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import type { Project } from '../project/project.ts';

/** Turns Convert rich text on, with Escape special characters. */
function converting(project: Project): void {
  project.compileSettings!.projectSettings.options.convertRichTextToMmd = { convert: true };
}

const CONVERTS = [
  ['off', () => undefined],
  ['on', converting],
] as const;

const COMMANDS = [
  ['item ingest', again],
  ['project uncompile', uncompiled],
] as const;

const ROW = '| :----- | -----: |\n| one | two |';

describe('a table of one row, which the compile writes under its alignment row', () => {
  it.each(CONVERTS)('comes in as a table of one row, with Convert rich text %s', async (_, set) => {
    const text = `Before.\n\n${ROW}\n\nAfter.\n`;
    const project = await taken({ 'a.md': text }, set);
    expect(await projectTables(project)).toEqual([
      [
        [
          { words: 'one', alignment: 'left' },
          { words: 'two', alignment: 'right' },
        ],
      ],
    ]);
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  describe.each(CONVERTS)('with Convert rich text %s', (_, set) => {
    it.each(
      COMMANDS.flatMap(([command, run]) =>
        (
          [
            ['a word', `Before.\n\n${ROW.replace('two', 'new words')}\n\nAfter.\n`],
            ['an alignment', `Before.\n\n${ROW.replace(':-----', ':-----:')}\n\nAfter.\n`],
            ['the text beside it', `Before now.\n\n${ROW}\n\nAfter now.\n`],
            [
              'a second row',
              'Before.\n\n| one | two |\n| :----- | -----: |\n| x | y |\n\nAfter.\n',
            ],
            ['no table', 'Before.\n\nAfter.\n'],
          ] as const
        ).map(([change, now]) => [command, change, now, run] as const),
      ),
    )('%s brings %s back', async (_command, _change, now, run) => {
      const project = await taken({ 'a.md': `Before.\n\n${ROW}\n\nAfter.\n` }, set);
      const { files, leftOut } = await run(project, { 'a.md': now });
      expect({ files, leftOut }).toEqual({ files: { 'a.md': now }, leftOut: [] });
      expect(await projectTables(project)).toHaveLength(now.includes('|') ? 1 : 0);
    });
  });

  it.each(COMMANDS)('%s keeps the last row under the heading row, and says why', async (_, run) => {
    for (const [, set] of CONVERTS) {
      const heading = '| one | two |\n| :----- | -----: |';
      const text = `Before.\n\n${heading}\n| x | y |\n\nAfter.\n`;
      const project = await taken({ 'a.md': text }, set);
      const held = await projectTables(project);
      const cut = { 'a.md': `Before.\n\n${heading}\n\nAfter.\n` };
      const { files, leftOut } = await run(project, cut);
      expect(files).toEqual({ 'a.md': text });
      expect(leftOut).toEqual([expect.stringContaining('a table of a heading row alone')]);
      expect(await projectTables(project)).toEqual(held);
    }
  });

  it.each(COMMANDS)('%s takes a row right under the one row', async (_, run) => {
    for (const [, set] of CONVERTS) {
      const project = await taken({ 'a.md': `Before.\n\n${ROW}\n\nAfter.\n` }, set);
      const { files } = await run(project, {
        'a.md': `Before.\n\n${ROW}\n| x | y |\n\nAfter.\n`,
      });
      expect(files).toEqual({
        'a.md': 'Before.\n\n| one | two |\n| :----- | -----: |\n| x | y |\n\nAfter.\n',
      });
    }
  });

  it('comes in with the footnote, the link and the look that a cell of it holds', async () => {
    const text =
      'Before.\n\n| :----- | :----- |\n| one[^cf1] | **two** and `x` |\n\nAfter.\n\n[^cf1]: A note.\n';
    const project = await taken({ 'a.md': text });
    expect(await projectTables(project)).toHaveLength(1);
    expect((await compiled(project))['a.md']).toContain(text.slice(0, text.indexOf('After.')));
  });

  it.each([
    ['at its own size', 20],
    ['at another size', 40],
  ])('takes new words beside an image in a cell, %s', async (_, size) => {
    const image = String.raw`{\*\shppict{\pict {\*\nisusfilename chart}\picw1\pich1\picwgoal${size}\pichgoal${size}\jpegblip ffd8}}`;
    const text = `Before${PARA}${table([[{ text: `words ${image} x` }, { text: 'other' }]])}${PLAIN}After`;
    for (const convert of [false, true]) {
      for (const change of [
        ['words', 'new'],
        ['other', 'new'],
      ] as const) {
        const back = await changedBack({ text }, change, (options) => {
          options.convertRichTextToMmd = { convert };
        });
        expect(back.compiled).toContain('| :----- | :----- |\n| words ![');
        expect(back.reasons).toEqual([]);
        const words = back.paragraphs.flatMap((each) => each.text);
        expect(words.some((piece) => piece.text.includes('new'))).toBe(true);
        expect(words.filter(({ note }) => note)).toHaveLength(1);
      }
    }
  });

  it('leaves each line that goes on where it is, above the table and under it', () => {
    const text = `# one\n\n${ROW}\n\n# two`;
    const last = text.lastIndexOf('#');
    const { children } = markdownTree(text, false, [0, last]);
    expect(children.map(({ type, position }) => [type, position!.start.offset])).toEqual([
      ['paragraph', 0],
      ['table', text.indexOf('|')],
      ['paragraph', last],
    ]);
  });

  it('stays text in code, and where no row stands under it', async () => {
    const text = [
      '```\n| :----- |\n| x |\n```',
      '| :----- | :----- |',
      '| :----- |\nwords',
      'End.\n',
    ].join('\n\n');
    const project = await blank({ 'a.md': text });
    await again(project);
    expect(await projectTables(project)).toEqual([]);
  });
});
