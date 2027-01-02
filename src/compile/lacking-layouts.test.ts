import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import type { LayoutDesign } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { itemTexts } from '../../test/known-edits.ts';
import { typed, TYPED_GAPS } from '../../test/typed-sections.ts';

const FILE = 'a.md';
const FENCE = { titles: false, prefix: '::: {file="a.md"}\n\n', suffix: '\n\n:::' };
const TEXTS = ['Guide.', 'Beta begins.\n\nBeta ends.'];

/** The file of a project with no text of its layout, as it was before the layout had any. */
const plain = (file: string) => file.replaceAll(/^:::.*$/gm, '').trimStart();

describe.each(TYPED_GAPS)('a file with no text of the layouts, with $gap', ({ make }) => {
  it.each([
    [
      'a whole text with other words',
      'Guide.',
      'Other words.',
      ['Other words.', 'Beta begins. Beta ends.'],
    ],
    ['a new word at the start', 'Guide.', 'New Guide.', ['New Guide.', 'Beta begins. Beta ends.']],
    [
      'a new paragraph at the end',
      'Beta ends.',
      'Beta ends.\n\nFresh.',
      ['Guide.', 'Beta begins. Beta ends. Fresh.'],
    ],
    [
      'a new paragraph at the start',
      'Guide.',
      'Fresh.\n\nGuide.',
      ['Fresh. Guide.', 'Beta begins. Beta ends.'],
    ],
    [
      'a last paragraph with other words',
      'Beta ends.',
      'Fresh.',
      ['Guide.', 'Beta begins. Fresh.'],
    ],
  ])('takes in %s', async (_, from, to, texts) => {
    const project = await typed(TEXTS, FENCE, make);
    const file = plain((await compiled(project))[FILE]!);
    const edit = file.replace(from, to);
    expect(edit).not.toBe(file);
    expect((await again(project, { [FILE]: edit })).leftOut).toEqual([]);
    expect(await itemTexts(project)).toEqual(texts);
  });
});

/** A project of one item, with text of the layout around it. */
async function one(around: Partial<LayoutDesign>) {
  return await typed(['Guide.'], around);
}

describe('a file of one item', () => {
  it('takes in other words where its layout has text before the item alone', async () => {
    const project = await one({ titles: false, prefix: '::: note\n\n' });
    expect((await again(project, { [FILE]: 'Other words.\n' })).leftOut).toEqual([]);
    expect(await itemTexts(project)).toEqual(['Other words.']);
  });

  it('names other words where the layout writes on the line of the text', async () => {
    const project = await one({ titles: false, prefix: 'Note: ' });
    const { leftOut } = await again(project, { [FILE]: 'Other words.\n' });
    expect(leftOut).toEqual([expect.stringContaining('a change beside "A"')]);
    expect(await itemTexts(project)).toEqual(['Guide.']);
  });

  it.each([
    ['a line that starts as the layout does', '::: info\n'],
    ['each line of the layout with other words', 'Info.\n\nGuide.\n\nEnd.\n'],
    ['each line with other words', 'Info.\n\nOther words.\n\nEnd.\n'],
    ['a part of the layout', ':::\n\nOther words.\n'],
    ['the start of the layout alone', '::: {file="a.md"}\n\nOther words.\n\nEnd.\n'],
  ])('keeps out, and names, %s', async (_, edit) => {
    const project = await one(FENCE);
    const { leftOut } = await again(project, { [FILE]: edit });
    expect(leftOut).not.toEqual([]);
    expect(await itemTexts(project)).toEqual(['Guide.']);
  });
});
