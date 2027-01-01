import { describe, expect, it } from 'vite-plus/test';
import { changedBack } from '../../test/changed-back.ts';
import type { ChangedBack } from '../../test/changed-back.ts';
import { STYLES } from '../../test/fixture.ts';
import { BULLET, CIRCLE, LIST, listItem, PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import type { Cell } from '../../test/rtf-builder.ts';
import type { ProjectOptions } from './project-options.ts';

/** Each paragraph's words, a cell's in brackets. */
const words = ({ paragraphs }: ChangedBack) =>
  paragraphs.map(({ text, cell }) => {
    const plain = text.map((piece) => piece.text).join('');
    return cell ? `[${plain}]` : plain;
  });

/** Turns Convert tables and lists to MultiMarkdown off. */
function unconverted(options: ProjectOptions): void {
  options.convertTablesAndListsToMmd = false;
}

/** A row whose two cells are one. */
const wide = (text: string): Cell[] => [{ text, merge: 'first' }, { merge: 'rest' }];

const GRID = table([
  [{ text: 'h1' }, { text: 'h2' }],
  [{ text: 'a1' }, { text: `one${PARA}two` }],
]);

describe('the uncompile of tables and lists', () => {
  it('brings changed words in and beside a table of merged rows back', async () => {
    const text = `${table([wide('x'), wide('y')])}${PLAIN}after`;
    const back = await changedBack({ text }, ['after', 'new']);
    expect(back.reasons).toEqual([]);
    expect(words(back).at(-1)).toBe('new');
    const inside = await changedBack({ text }, ['| y', '| z']);
    expect(inside.reasons).toEqual([]);
    expect(words(inside)).toEqual(['[x]', '[]', '[z]', '[]', 'after']);
  });

  it('brings a changed cell back beside a justified column and a style in a cell', async () => {
    const cells: Cell[][] = [
      [{ text: 'h1', align: 'qj' }, { text: '<$Scr_Ps::0>h2<!$Scr_Ps::0>' }],
      [{ text: 'a1', align: 'qj' }, { text: 'a2' }],
    ];
    const item = { text: `${table(cells)}${PLAIN}after`, styles: [STYLES.heading] };
    const beside = await changedBack(item, ['a2', 'new']);
    expect(beside.compiled).toContain('| h1 | # h2 |\n| ----- | :----- |');
    expect(beside.reasons).toEqual([]);
    expect(words(beside)).toEqual(['[h1]', '[h2]', '[a1]', '[new]', 'after']);
    const inside = await changedBack(item, ['h2', 'new']);
    expect(inside.reasons).toEqual([]);
    expect(words(inside)).toEqual(['[h1]', '[new]', '[a1]', '[a2]', 'after']);
    const { reasons } = await changedBack(item, ['# h2', 'h2']);
    expect(reasons).toEqual([
      { reason: 'refused', why: expect.stringContaining('the text of a paragraph style') },
    ]);
  });

  it('brings a changed cell back into its table where no table converts', async () => {
    const text = `Intro${PARA}${GRID}${PLAIN}after`;
    const back = await changedBack({ text }, ['two', 'new'], unconverted);
    expect(back.compiled).toContain('Intro\nh1\nh2\na1\none\ntwo\nafter');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['Intro', '[h1]', '[h2]', '[a1]', '[one]', '[new]', 'after']);
  });

  it('brings a changed item of a nested list back where no list converts', async () => {
    const text = `${LIST}${listItem(1, 0, BULLET, 'one')}${listItem(1, 1, CIRCLE, 'two')}${PLAIN}after`;
    const back = await changedBack({ text }, ['two', 'new'], unconverted);
    expect(back.compiled).toContain('\t•\tone\n\t◦\ttwo\nafter');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['one', 'new', 'after']);
  });

  it.each([
    ['a line that went into another', '\n\t◦\ttwo', 'two', 'came or went'],
    ['an item that lost its marker', '\t◦\ttwo', '\t◦ two', 'lost the marker'],
  ])('says why %s does not come back where no list converts', async (_, was, now, why) => {
    const text = `${LIST}${listItem(1, 0, BULLET, 'one')}${listItem(1, 1, CIRCLE, 'two')}${PLAIN}after`;
    const { reasons } = await changedBack({ text }, [was, now], unconverted);
    expect(reasons).toEqual([{ reason: 'refused', why: expect.stringContaining(why) }]);
  });

  it('keeps an empty cell where no table converts', async () => {
    const text = `${table([
      [{ text: 'a' }, { text: '' }],
      [{ text: 'b' }, { text: 'c' }],
    ])}${PLAIN}after`;
    const back = await changedBack({ text }, ['a\n\nb', 'x\n\ny'], unconverted);
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['[x]', '[]', '[y]', '[c]', 'after']);
  });

  it('keeps the merged cells of a row where no table converts', async () => {
    const text = `${table([wide('x'), wide('y')])}${PLAIN}after`;
    const back = await changedBack({ text }, ['y', 'z'], unconverted);
    expect(back.compiled).toBe('x\ny\nafter');
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['[x]', '[]', '[z]', '[]', 'after']);
  });

  it('brings changed words apart from every table back where no table converts', async () => {
    const back = await changedBack(
      { text: `Intro${PARA}${PARA}after` },
      ['after', 'new'],
      unconverted,
    );
    expect(back.reasons).toEqual([]);
    expect(words(back)).toEqual(['Intro', '', 'new']);
  });
});
