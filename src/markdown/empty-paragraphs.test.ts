import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { blocksTaken, emptyParagraphs, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const CODE = '```\ncode\n```';

describe.each([
  ['item ingest', again],
  ['project uncompile', uncompiled],
] as const)('the empty paragraphs of an edited file: %s', (_, take) => {
  it.each([
    [
      'the first and the last paragraph change places, and one changes',
      '*the* w1x\n\n`w9x`\n\n**w10x**\n',
      '**w10x**\n\n`w9x`\n\n*the* w9001x\n',
    ],
    ['words come after words in a character style', '*one* two\n', '*one* two\n\nnew\n'],
    ['words come after a list alone', '* one\n* two\n', '* one\n* two\n\nnew\n'],
    ['words come after a list', 'a b\n\n* one\n', 'a b\n\n* one\n\nnew\n'],
    ['a list comes before words', 'a b\n\nc d\n', 'a b\n\n* one\n\nc d\n'],
    ['words come after code', `a b\n\n${CODE}\n`, `a b\n\n${CODE}\n\nnew\n`],
    ['code comes between words', 'a b\n\nc d\n', `a b\n\n${CODE}\n\nc d\n`],
    [
      'words come after Markdown as typed',
      '### <b>one</b> two\n\nc d\n',
      '### <b>one</b> two\n\nnew\n\nc d\n',
    ],
  ])('adds none where %s', async (_name, was, now) => {
    const project = await taken({ 'a.md': was });
    // Raw markup has an empty paragraph for each of its own empty lines.
    const own = await emptyParagraphs(project);
    expect(await take(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      changedItems: 1,
      files: { 'a.md': now },
    });
    expect(await emptyParagraphs(project)).toBe(own);
  });

  it("takes a link's definition out, which Markdown reads as no paragraph", async () => {
    const project = await taken({ 'a.md': '* one\n\n[w]: a.md\n\nlast words\n' });
    const now = '* one\n\nlast words\n';
    expect(await take(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      files: { 'a.md': now },
    });
  });

  describe('in an item whose blocks have an empty paragraph between them', () => {
    it.each([
      ['a paragraph in the middle goes', ['aa', 'bb', 'cc'], ['aa', 'cc']],
      ['a list in the middle goes', ['aa', '* bb', 'cc'], ['aa', 'cc']],
      ['a quote in the middle goes', ['aa', '> bb', 'cc'], ['aa', 'cc']],
      ['the last two paragraphs change places', ['aa', 'bb', 'cc'], ['aa', 'cc', 'bb']],
    ])('leaves one between each two, where %s', async (_name, was, now) => {
      for (const spacing of ['unspaced, typed', 'spaced, typed'] as const) {
        const project = await blocksTaken(`${was.join('\n\n')}\n`, SPACINGS[spacing]);
        const text = now.join('\n\n');
        expect(await take(project, { 'a.md': text })).toMatchObject({
          leftOut: [],
          files: { 'a.md': text },
        });
        expect(await emptyParagraphs(project)).toBe(now.length - 1);
      }
    });

    it.each([
      ['code in the middle goes', `aa\n\n${CODE}\n\n\ncc`, 'aa\n\ncc', 1],
      ['words come after code', `${CODE}\n\n\ncc`, `${CODE}\n\n\nnew\n\ncc`, 2],
    ])('keeps the empty line of each, where %s', async (_name, was, now, empties) => {
      const project = await blocksTaken(was, SPACINGS['unspaced, typed']);
      expect(await compiled(project)).toEqual({ 'a.md': was });
      expect(await take(project, { 'a.md': now })).toMatchObject({
        leftOut: [],
        files: { 'a.md': now },
      });
      expect(await emptyParagraphs(project)).toBe(empties);
    });
  });

  describe('in a format with no paragraph spacing, whose item has none', () => {
    it.each([
      ['after a list', ['* one\n* two', 'last']],
      ['after a table', ['| a | b |\n| :----- | :----- |\n| c | d |', 'last']],
      ['before a list', ['first', '* one\n* two']],
    ])('adds one alone, where words come %s and before the next block', async (_name, blocks) => {
      const project = await blocksTaken(`${blocks.join('\n\n')}\n`, SPACINGS.unspaced);
      expect(await emptyParagraphs(project)).toBe(0);
      const now = [blocks[0], 'new', blocks[1]].join('\n\n');
      expect(await take(project, { 'a.md': now })).toMatchObject({
        leftOut: [],
        files: { 'a.md': now },
      });
      expect(await emptyParagraphs(project)).toBe(1);
    });
  });
});

describe('the empty paragraphs of an item that sets a table by its words alone', () => {
  it('stay as they are where the table changes places with raw markup', async () => {
    const table = '| a | b |\n| :----- | :----- |\n| c | d |';
    const raw = '| e | f |\n| --- | --- |\n| [g](https://a.example "t") | h |';
    const was = ['aa', table, raw, '> cc'].join('\n\n');
    const project = await blocksTaken(was, SPACINGS['unspaced, rich']);
    expect(await emptyParagraphs(project)).toBe(0);
    const now = ['aa', raw, table, '> cc'].join('\n\n');
    expect(await uncompiled(project, { 'a.md': now })).toMatchObject({
      leftOut: [],
      files: { 'a.md': now },
    });
    expect(await emptyParagraphs(project)).toBe(0);
  });
});
