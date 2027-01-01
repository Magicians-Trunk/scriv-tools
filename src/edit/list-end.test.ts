/** The space that ends a list in no style, as items come after it and go. */
import { describe, expect, it } from 'vite-plus/test';
import { A, bullet, read, save } from '../../test/editable-project.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { readParagraphs } from './edit-pieces.ts';
import { withListEnds } from './list-end.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { pointsIn } from './paragraph-spacing.ts';

const item = (words: string): WrittenParagraph => ({
  text: [{ text: words }],
  list: { ordered: false, level: 0 },
});
/** An item with an empty line's space after it. */
const spaced = (words: string) => `\\pard\\sa240${bullet(words)}`;
/** The items of a list that ends its text. */
const ended = (items: readonly string[]) => items.join('').slice(0, -PARA.length);

const LIST = ended([bullet('one'), bullet('two'), spaced('three')]);
const LOOSE = ended(['one', 'two', 'three'].map(spaced));

/** The space after each paragraph, once an editor that shows no space changes them. */
async function spacesAfter(
  text: string,
  change: (paragraphs: WrittenParagraph[]) => WrittenParagraph[],
) {
  const { model } = await read([A(text)]);
  const document = await model.documents.promises.text('A');
  const before = readParagraphs(model.project, document);
  const after = change(before);
  const edits = withListEnds(document, paragraphEdits('A', before, after));
  await save(model, edits);
  return (await model.documents.promises.text('A')).paragraphs.map(
    ({ format }) => pointsIn(format).spaceAfter,
  );
}

describe('the space that ends a list', () => {
  it.each<[string, (paragraphs: WrittenParagraph[]) => WrittenParagraph[], number[]]>([
    ['goes to the last new item', (all) => [...all, item('x'), item('y')], [0, 0, 0, 0, 12]],
    [
      'goes to the item before the last one, where that one goes',
      (all) => all.slice(0, 2),
      [0, 12],
    ],
    [
      'stays where an item comes in the middle',
      (all) => all.toSpliced(1, 0, item('x')),
      [0, 0, 0, 12],
    ],
    ['stays where an item goes from the middle', (all) => all.toSpliced(1, 1), [0, 12]],
  ])('%s', async (_, change, spaces) => {
    expect(await spacesAfter(LIST, change)).toEqual(spaces);
  });

  it('stays after each item of a list that has it between them', async () => {
    expect(await spacesAfter(LOOSE, (all) => [...all, item('x')])).toEqual([12, 12, 12, 12]);
    expect(await spacesAfter(LOOSE, (all) => all.slice(0, 2))).toEqual([12, 12]);
  });

  it('stays with an item where a new one after it is in a style', async () => {
    const styled = { ...item('x'), style: 'Heading 1' };
    expect((await spacesAfter(LIST, (all) => [...all, styled])).slice(0, 3)).toEqual([0, 0, 12]);
  });

  it('goes to a new item in the place of the last one', async () => {
    const { model } = await read([A(LIST)]);
    const document = await model.documents.promises.text('A');
    const edits = withListEnds(document, [
      { item: 'A', edit: { kind: 'remove', first: 2, count: 1 } },
      {
        item: 'A',
        edit: {
          kind: 'insert',
          at: 3,
          paragraphs: [item('x')].map(({ text, list }) => ({ text, list: list! })),
        },
      },
    ]);
    expect(edits.map(({ edit }) => edit)).toEqual([
      { kind: 'remove', first: 2, count: 1 },
      { kind: 'insert', at: 3, paragraphs: [{ ...item('x'), space: { spaceAfter: 12 } }] },
    ]);
  });
});

it('a new item takes no space of the text beside its list', async () => {
  const text = `\\pard\\sa240 above${PARA}below`;
  expect(await spacesAfter(text, (all) => all.toSpliced(1, 0, item('x')))).toEqual([12, 0, 12]);
});
