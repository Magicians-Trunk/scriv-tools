/**
 * The soft wraps of a file that comes in. Scrivener writes a line break in a paragraph as `\uc0\u8232 `,
 * as `followups.scriv` and `leftovers.scriv` hold it, and never a line feed. A soft wrap is a space.
 */
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf, taken, wrapped } from '../../test/ingest-again.ts';
import { blank, compiled, ingested, inUse, put } from '../../test/ingested-folder.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { bare } from '../../test/round-trip.ts';
import { latin1Text } from '../project/files.ts';
import { wrapsJoined } from './soft-wraps.ts';

/** A file with a soft wrap in each kind of paragraph. */
const WRAPPED = [
  '# A',
  'One *two',
  'three* four.',
  '* item',
  '  goes on',
  '> quote',
  '> goes on',
  'Note[^cf1].',
  '[^cf1]: Note [the',
  '    link](https://example.com) end.',
];
const FILE = `${WRAPPED[0]}\n\n${WRAPPED[1]}\n${WRAPPED[2]}\n\n${WRAPPED[3]}\n${WRAPPED[4]}\n\n${WRAPPED[5]}\n${WRAPPED[6]}\n\n${WRAPPED[7]}\n\n${WRAPPED[8]}\n${WRAPPED[9]}\n`;

/** The RTF of the last item of `a.md`. */
async function rtfOf(project: Blank): Promise<string> {
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const file = path.join(project.dir, 'Files', 'Data', id, 'content.rtf');
  return latin1Text(await project.files.promises.readFile(file));
}

describe('a soft wrap in a file', () => {
  it('comes in as a space in each kind of paragraph', async () => {
    const project = await taken({ 'a.md': FILE }, undefined, inUse);
    const rtf = await rtfOf(project);
    expect(rtf).not.toContain('\\u10 ');
    const text = (await compiled(project))['a.md']!;
    expect(text).toContain('One *two three* four.');
    expect(text).toContain('* item goes on\n');
    expect(text).toContain('> quote goes on\n');
    expect(text).toContain('Note [the link](https://example.com) end.');
  });

  it('is no change in a second ingest, nor where the file wraps at another word', async () => {
    const project = await taken({ 'a.md': FILE }, undefined, inUse);
    const nothing = { leftOut: [], newItems: 0, changedItems: 0 };
    expect(await again(project)).toMatchObject(nothing);
    const other = FILE.replace('item\n  goes on', 'item goes\n  on').replace(
      'three* four',
      'three*\nfour',
    );
    expect(other).not.toBe(FILE);
    const rtf = await rtfOf(project);
    expect(await again(project, { 'a.md': other })).toMatchObject(nothing);
    expect(await rtfOf(project)).toBe(rtf);
    const { result } = await ingested(project);
    expect(result.writtenOtherwise).toEqual([
      'a.md: The compile joins 5 wrapped lines to the line before, the first on line 4.',
    ]);
  });

  it.each([
    ['a paragraph', 'One two three\n', 'One two\nthree \n'],
    ['a paragraph with a tab', 'One two three\n', 'One two\nthree\t\n'],
    ['two spaces', 'One  two\n', 'One\ntwo\n'],
    ['a space of Thai', 'ไทย ดี\n', 'ไทย\nดี\n'],
  ])('is no change in a second ingest at the end or the spaces of %s', async (_, was, now) => {
    const project = await taken({ 'a.md': `# A\n\n${was}` });
    const before = await rtfOf(project);
    await put(project, { 'a.md': `# A\n\n${now}` });
    const { result } = await ingested(project);
    expect(result).toMatchObject({ leftOut: [], changedItems: 0 });
    expect(result.writtenOtherwise).toEqual([expect.stringContaining('joins 1 wrapped line')]);
    expect(await rtfOf(project)).toBe(before);
  });

  it.each([
    ['a list', '* One two three\n* Four\n', '* One two\n  three \n* Four\n'],
    ['a list with a tab', '* One two three\n* Four\n', '* One two\n  three\t\n* Four\n'],
    ['a quote', '> One two three\n', '> One two\n> three \n'],
    ['a quote with a tab', '> One two three\n', '> One two\n> three\t\n'],
  ])('joins in a second ingest before a space at the end of %s', async (_, was, now) => {
    const project = await taken({ 'a.md': `# A\n\n${was}` }, undefined, inUse);
    const before = (await compiled(project))['a.md']!;
    await put(project, { 'a.md': `# A\n\n${now}` });
    const { result } = await ingested(project);
    expect(result.writtenOtherwise).toEqual([expect.stringContaining('joins 1 wrapped line')]);
    expect(result.leftOut).toEqual([]);
    const text = (await compiled(project))['a.md']!;
    const [ended, endedBefore] = [text, before].map((each) => each.replaceAll(/[ \t]+$/gm, ''));
    expect(ended).toBe(endedBefore);
  });

  it('joins in the words that a second ingest changes', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne two three four.\n' });
    const result = await again(project, { 'a.md': '# A\n\nOne new\nwords here four.\n' });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toBe('# A\n\nOne new words here four.\n');
    const noted = await taken({ 'a.md': 'x[^cf1]\n\n[^cf1]: one\n    two\n' });
    const files = { 'a.md': 'x[^cf1]\n\n[^cf1]: one\n    three\n' };
    expect((await again(noted, files)).files['a.md']).toContain('[^cf1]: one three');
    expect(await rtfOf(project)).not.toContain('\\u10 ');
  });

  it('leaves no empty text of a bold run that is a line end alone', async () => {
    const project = await taken({ 'a.md': '字**\n**字\n' });
    expect(await rtfOf(project)).not.toContain('\\u10 ');
    const plain = await taken({ 'a.md': '*字*\n*字*\n' });
    expect(await compiled(plain)).toEqual({ 'a.md': '*字字*\n' });
  });

  it('joins in the text of an item that its layout starts, in a second ingest', async () => {
    const project = await taken({ 'a.md': 'One two.\n' }, async (made) =>
      wrapped(made, { prefix: 'See ', suffix: ' end' }),
    );
    expect(await compiled(project)).toEqual({ 'a.md': 'See One two. end\n' });
    const result = await again(project, { 'a.md': 'See One\nnew two. end\n' });
    expect(result.files).toEqual({ 'a.md': 'See One new two. end\n' });
  });

  it.each([
    ['Chinese', '中文\n字。\n下 one\ntwo', '中文字。下 one two'],
    ['Japanese', 'かな\nカナ', 'かなカナ'],
    ['Thai', 'ภาษา\nไทย', 'ภาษาไทย'],
    ['Korean, which writes spaces,', '안녕\n하세요', '안녕 하세요'],
    ['Chinese after its ellipsis', '然后……\n他', '然后……他'],
    ['Chinese after its dash', '他——\n她', '他——她'],
    ['Chinese after a curly quote', '他说“好”\n然后', '他说“好”然后'],
    ['Chinese before a curly quote', '他说\n“好”', '他说“好”'],
    ['Chinese after a yen sign', '５０￥\n字', '５０￥字'],
    ['Japanese after an emoji', '好😀\n好', '好😀好'],
    ['Japanese after an emoji alone', '😀\n好', '😀好'],
    ['English beside an emoji', 'a 😀\n😀 b', 'a 😀 😀 b'],
    [
      'English after a curly quote',
      '“Yes”\nhe said —\nonce…\nor twice',
      '“Yes” he said — once… or twice',
    ],
    ['emoji alone', '😀\n😀', '😀 😀'],
    ['English beside Chinese', '中文\nabc\n字', '中文 abc 字'],
  ])('joins %s', (_, text, joined) => {
    expect(wrapsJoined([{ value: text }])).toEqual([{ value: joined }]);
  });

  it('is named once for each file, with the count of its lines, by the dry run and the ingest', async () => {
    const project = await inUse({ 'a.md': FILE, 'b.md': '# B\n\nNo wrap.\n' });
    const { classification, result } = await ingested(project);
    const said = 'The compile joins 4 wrapped lines to the line before, the first on line 4.';
    const [a, b] = classification.files;
    expect(a!.otherwise).toContain(said);
    expect(b!.otherwise).toBeUndefined();
    expect(result.writtenOtherwise).toEqual([`a.md: ${said}`]);
  });

  it('is counted by the lines of the file, and not by a character reference to a line feed', async () => {
    const project = await blank({ 'a.md': '# A\n\na&#10;b\n\n`c\nd`\n' });
    const { classification } = await ingested(project);
    const said = 'The compile joins 1 wrapped line to the line before, the first on line 6.';
    expect(classification.files[0]!.otherwise).toContain(said);
    expect(await compiled(project)).toEqual({ 'a.md': '# A\n\na&#10;b\n\n`c d`\n' });
  });

  it('is no wrap in raw markup, whose lines are paragraphs', async () => {
    const text = '# A\n\n<div>\nx\n</div>\n\n<!-- a\n\nb -->\n\nEnd.\n';
    const project = await taken({ 'a.md': text });
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
  });

  it('is a paragraph for each line where the format writes each on its own line', async () => {
    const trip = await ingestTrip(bare, '# Alpha\n\none\ntwo\nthree');
    expect(trip.items).toEqual([['Alpha', 'one', 'two', 'three']]);
    expect(trip.otherwise).toEqual([]);
    expect(trip.again).toBe(trip.file);
  });

  it('stays beside a hard break in a footnote, which comes in as raw markup', async () => {
    const text = 'x[^cf1]\n\n[^cf1]: a\\\n    b\n    c\n';
    const project = await taken({ 'a.md': text });
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await again(project)).toMatchObject({ leftOut: [], changedItems: 0 });
    const { files } = await again(project, { 'a.md': text.replace('c\n', 'd\n') });
    expect(files['a.md']).toMatch(/a\\\n +b d/);
  });

  it('is a paragraph beside a footnote where each paragraph is on its own line', async () => {
    const text = 'a[^cf1]\nb\n\n[^cf1]: n';
    const project = await blocksTaken(text, SPACINGS.unspaced);
    expect(await compiled(project)).toEqual({ 'a.md': text });
    expect(await rtfOf(project)).toMatch(/end_Scrv_fn\\}\\\nb/);
  });
});
