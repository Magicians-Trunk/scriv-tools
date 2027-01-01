import { describe, expect, it } from 'vite-plus/test';
import { compiled, converting, fromFolder, ingested, put } from '../../test/ingested-folder.ts';
import { heldEmptyLines, withHeldEmptyLines } from './held-empty-lines.ts';

const FRONT = '---\ntitle: x\n---\n';
const BODY = '# One\n\nWords.\n\n* a\n* b\n\n## Two\n\nLast.\n';
const TABLE = '| a |\n| :----- |\n| b |';
const LOST = 'The file ends in a line break that the compile does not write.';
const MORE = 'The compile ends the file in a line break that the file does not have.';

/** What an ingest of an edited file says of it, and the file that the project then compiles to. */
async function edited(was: string, now: string, as?: 'items' | 'one-item') {
  const project = await fromFolder({ 'a.md': was });
  await ingested(project, 'GitHub', undefined, undefined, as);
  await put(project, { 'a.md': now });
  const { classification, result } = await ingested(project, 'GitHub', undefined, undefined, as);
  const [file] = withHeldEmptyLines(classification, result.emptyLines).files;
  return {
    again: (await compiled(project))['a.md'],
    otherwise: file!.otherwise,
    kinds: file!.changes?.map(({ kind }) => kind),
    result,
  };
}

describe('an edit of the empty lines of a file that the project compiles', () => {
  it.each([
    [
      'two after a paragraph',
      BODY,
      BODY.replace('Words.\n\n', 'Words.\n\n\n'),
      'The compile leaves out empty lines before 1 block, the first on line 6.',
      ['fewer'],
    ],
    [
      'one under front matter',
      FRONT + BODY,
      `${FRONT}\n${BODY}`,
      'The compile leaves out empty lines before 1 block, the first on line 5.',
      ['fewer'],
    ],
    [
      'one above the text',
      BODY,
      `\n${BODY}`,
      'The compile leaves out empty lines before 1 block, the first on line 2.',
      ['fewer'],
    ],
    [
      'none before a heading',
      BODY,
      BODY.replace('\n\n## Two', '\n## Two'),
      'The compile writes empty lines more before 1 block, the first on line 7.',
      ['more'],
    ],
    [
      'a paragraph right under front matter',
      FRONT + BODY,
      `${FRONT}New.\n\n${BODY}`,
      'The compile writes empty lines more before 1 block, the first on line 4.',
      ['more'],
    ],
    ['one at the end', BODY, `${BODY}\n`, LOST, ['lastLineLost']],
    ['no line break at the end', BODY, BODY.slice(0, -1), MORE, ['lastLineAdded']],
  ])('is named where the compile writes it otherwise: %s', async (_, was, now, said, kinds) => {
    const { again, otherwise, kinds: found, result } = await edited(was, now);
    expect(again).not.toBe(now);
    expect(otherwise).toEqual([said]);
    expect(found).toEqual(kinds);
    expect(result.writtenOtherwise).toEqual([`a.md: ${said}`]);
  });

  it('is not named where the compile writes the same bytes', async () => {
    const now = `${TABLE}\n\n${BODY}`;
    const { again, otherwise, result } = await edited(BODY, now, 'items');
    expect(again).toBe(now);
    expect(otherwise).toBeUndefined();
    expect(result.writtenOtherwise).toEqual([]);
  });

  it('is named beside a change that stays out', async () => {
    const now = BODY.replace('Words.\n\n', 'Words.\n\n\n').replace('Last.', '---');
    const { otherwise, result } = await edited(BODY, now);
    expect(result.leftOut).toHaveLength(1);
    expect(otherwise).toEqual([
      'The compile leaves out empty lines before 1 block, the first on line 6.',
    ]);
  });

  it('leaves what the review says of the rest of the file, and of a new file', async () => {
    const project = await fromFolder({ 'a.md': BODY });
    await ingested(project);
    await put(project, { 'a.md': BODY.replace('* a\n* b', '- a\n- b'), 'new.md': `\n${BODY}` });
    const { classification, result } = await ingested(project);
    const { files } = withHeldEmptyLines(classification, result.emptyLines);
    expect(files.map(({ changes = [] }) => changes.map(({ kind }) => kind))).toEqual([
      ['items'],
      ['fewer'],
    ]);
  });
});

describe('heldEmptyLines', () => {
  it('compares no place beside words that differ', () => {
    expect(heldEmptyLines('a\n\n\nb\n\nc\n', 'a\n\nx\n\nc\n')).toEqual({ more: [], fewer: [] });
  });

  it('says nothing of two texts with no word in common', () => {
    expect(heldEmptyLines('', 'a\n')).toEqual({ more: [], fewer: [] });
  });

  it('counts no line that ends a wrapped line', () => {
    expect(heldEmptyLines('a\nb\n\nc', 'a b\n\n\nc')).toEqual({ more: [4], fewer: [] });
  });
});

describe('a table that opens an item, in a compile that converts rich text', () => {
  it('keeps the empty line before the heading after it', async () => {
    const text = `${TABLE}\n\n## Two\n`;
    const project = await fromFolder({ 'a.md': text }, converting);
    const { classification } = await ingested(project, 'GitHub', undefined, undefined, 'one-item');
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(classification.files[0]!.otherwise).toBeUndefined();
  });
});
