import { describe, expect, it } from 'vite-plus/test';
import { again, itemsOf, SECTIONS } from '../../test/ingest-again.ts';
import { fromFolder, ingested } from '../../test/ingested-folder.ts';

const SAID =
  'has a line under it and stands inside the text of an item. It starts an item of its own in a file that is new. To give it one here, split the item in the project, right before the heading.';

/** What a second ingest says, with an item for each section, of a project that held each file in one item. */
async function saidOf(text: string, as: 'items' | 'one-item' = 'items') {
  const project = await fromFolder({ 'a.md': text });
  await ingested(project, 'GitHub', undefined, undefined, 'one-item');
  const { result } = await ingested(project, 'GitHub', undefined, undefined, as);
  expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0 });
  expect(await itemsOf(project, 'a.md')).toHaveLength(1);
  return result.standing;
}

describe('ingestByRules again: a heading with a line under it inside an item', () => {
  it.each([
    ['one heading', '# A\n\nOne.\n\nHead\n---\n\nx\n', [`a.md: the heading on line 5 ${SAID}`]],
    [
      'more headings, once for the file',
      '---\ntitle: T\n---\n\nTop\n===\n\nOne.\n\nHead\n---\n\nx\n\nHead\n---\n\ny\n',
      [
        'a.md: 2 headings have a line under them and stand, the first on line 10, inside the text of an item. Each starts an item of its own in a file that is new. To give it one here, split the item in the project, right before the heading.',
      ],
    ],
    ['the heading that opens the item', 'Top\n===\n\nOne.\n', []],
    ['headings with hashes', SECTIONS, []],
    ['the end of a metadata block', '# A\n\nOne.\n\n---\nname: x\n---\n\ny\n', []],
  ])('names %s', async (_, text, said) => {
    expect(await saidOf(text)).toEqual(said);
  });

  it('names none where each file comes in as one item', async () => {
    expect(await saidOf('# A\n\nOne.\n\nHead\n---\n\nx\n', 'one-item')).toEqual([]);
  });

  it('names none that has an item, or that the project does not have', async () => {
    const text = '# A\n\nOne.\n\nHead\n---\n\nx\n';
    const project = await fromFolder({ 'a.md': text });
    await ingested(project, 'GitHub', undefined, undefined, 'items');
    expect((await again(project)).standing).toEqual([]);
    const { standing } = await again(project, { 'a.md': `${text}\nNew\n---\n\ny\n` });
    expect(standing).toEqual([]);
  });
});
