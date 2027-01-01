import { describe, expect, it } from 'vite-plus/test';
import { A, bullet, read } from '../../test/editable-project.ts';
import { spaceOfLines } from '../document/paragraph-spacing.ts';
import { listsInOneLook, partsLists } from './list-looks.ts';
import type { ListShape } from './edit-lists.ts';
import type { ReadParagraph } from './edit-pieces.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';

const STYLES = { bullet: 'Bullets', numbered: 'Numbers' };

/** An item of a list, by its words, its level and its style. */
const item = (words: string, level = 0, style?: string): WrittenParagraph => ({
  text: [{ text: words }],
  list: { ordered: false, level } satisfies ListShape,
  ...(style === undefined ? {} : { style }),
});
/** The same in a numbered list. */
const numbered = (text: string, level: number, style?: string) => ({
  ...item(text, level, style),
  list: { ordered: true, level },
});
const styled = (words: string) => item(words, 0, STYLES.bullet);
const words = (text: string): WrittenParagraph => ({ text: [{ text }] });

/** A document with an item for each word, and the paragraphs that it is read as. */
async function held(paragraphs: readonly WrittenParagraph[]) {
  const { model } = await read([A(paragraphs.map(({ text }) => bullet(text[0]!.text)).join(''))]);
  const document = await model.documents.promises.text('A');
  return {
    document,
    before: paragraphs.map((each, paragraph): ReadParagraph => ({ ...each, paragraph })),
  };
}

/** What the paragraphs come to, where the document held others. */
async function inOne(was: readonly WrittenParagraph[], now: readonly WrittenParagraph[]) {
  const { document, before } = await held(was);
  return listsInOneLook(document, before, now, STYLES);
}

const TIGHT = [styled('one'), styled('two'), styled('three')];
const MOVED = [styled('one'), item('two', 1), styled('three')];
const SPACE = { spaceAfter: spaceOfLines(1) };

describe('a list with an inner item in no style', () => {
  it('takes no list style, and its last item the space that ends it', async () => {
    expect(partsLists(MOVED, STYLES)).toBe(true);
    expect(await inOne(TIGHT, MOVED)).toEqual([
      item('one'),
      item('two', 1),
      { ...item('three'), ...SPACE },
    ]);
  });

  it('takes no list style in a numbered list too', async () => {
    const was = [numbered('one', 0, STYLES.numbered), numbered('two', 0, STYLES.numbered)];
    expect(await inOne(was, [was[0]!, numbered('two', 1)])).toEqual([
      numbered('one', 0),
      { ...numbered('two', 1), ...SPACE },
    ]);
  });

  it('takes no space where the document holds it in no style already', async () => {
    const plain = [item('one'), item('two', 1), item('three')];
    expect(await inOne(plain, MOVED)).toEqual(plain);
  });

  it('is in one look where it is new', async () => {
    const after = [words('x'), ...MOVED, words('y')];
    expect(await inOne([words('x')], after)).toEqual([
      words('x'),
      item('one'),
      item('two', 1),
      { ...item('three'), ...SPACE },
      words('y'),
    ]);
  });

  it('leaves a list of another kind right after it as it was', async () => {
    const after = [...MOVED, numbered('first', 0, STYLES.numbered)];
    expect(await inOne([...TIGHT, after[3]!], after)).toEqual([
      item('one'),
      item('two', 1),
      { ...item('three'), ...SPACE },
      after[3],
    ]);
  });

  it('leaves an older list with the same words as it was', async () => {
    const older = [styled('Yes'), item('No', 1), words('x')];
    const was = [...older, styled('Yes'), styled('No')];
    const after = [...older, styled('Yes'), item('No', 1)];
    expect(await inOne(was, after)).toEqual([
      ...older,
      item('Yes'),
      { ...item('No', 1), ...SPACE },
    ]);
  });

  it('stays as it was where it had two looks before, and each word of it changes', async () => {
    const after = [styled('uno'), item('dos', 1), styled('tres')];
    expect(await inOne(MOVED, after)).toEqual(after);
  });

  it('stays as it was where it had two looks before', async () => {
    const after = [...MOVED, styled('four')];
    expect(await inOne(MOVED, after)).toEqual(after);
  });
});

it.each([
  ['a list in one style', TIGHT],
  ['a list in none', [item('one'), item('two', 1)]],
  ['a list whose inner item has a style of its own', [styled('one'), item('two', 1, 'Mine')]],
  ['items that other text parts', [styled('one'), words('x'), item('two', 1)]],
  [
    'a list in a cell',
    MOVED.map((each, part) => ({ ...each, cell: { table: 0, row: 0, column: 0, part } })),
  ],
])('%s stays as it is', async (_, paragraphs) => {
  expect(partsLists(paragraphs, STYLES)).toBe(false);
  expect(await inOne(TIGHT, paragraphs)).toEqual(paragraphs);
});
