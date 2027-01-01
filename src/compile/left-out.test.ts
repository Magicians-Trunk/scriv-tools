import { describe, expect, it } from 'vite-plus/test';
import { LeftOut } from './left-out.ts';
import { listed } from './listed.ts';

/** A title for each item, by its ID. */
const titleOf = async (item: string) => `Title ${item}`;

describe('the settings that a compile left out', () => {
  it('gives one warning for each, with its name, its pane, and where the compile met it', async () => {
    const leftOut = new LeftOut();
    leftOut.in('A').add('styles/look-unplaced', 'the style "Loud"');
    leftOut.in('B').add('styles/look-unplaced', 'the style "Loud"');
    leftOut.in('C').add('styles/look-unplaced', 'the style "Calm"');
    leftOut.in('D').add('styles/look-unplaced');
    leftOut.add('separators/placeholders');
    expect(await leftOut.warnings(new Set(), titleOf)).toEqual([
      {
        message:
          '“Bold and italic of a style, where Markdown would not read them” (Styles): The marks of the bold or the italics go around the text alone, or are missing. It is in the style "Loud" and the style "Calm", in "Title A", "Title B", "Title C" and 1 more.',
        item: 'A',
        setting: {
          id: 'styles/look-unplaced',
          name: 'Bold and italic of a style, where Markdown would not read them',
          pane: 'Styles',
        },
      },
      {
        message:
          '“Placeholders in a custom separator” (Separators): The compile leaves the placeholder as it is in the separator, since it cannot fill it in.',
        setting: {
          id: 'separators/placeholders',
          name: 'Placeholders in a custom separator',
          pane: 'Separators',
        },
      },
    ]);
  });

  it('says nothing of what only the items outside the compile group hold', async () => {
    const leftOut = new LeftOut();
    leftOut.in('OUT').add('styles/look-unplaced');
    const copied = leftOut.copy();
    copied.in('IN').add('styles/look-unplaced');
    expect(await leftOut.warnings(new Set(['OUT']), titleOf)).toEqual([]);
    expect(await copied.warnings(new Set(['OUT']), titleOf)).toMatchObject([{ item: 'IN' }]);
  });

  it('takes what a part sets only where the compile converts rich text, if it needs that', async () => {
    const leftOut = new LeftOut();
    const parts = [
      { setting: 'styles/look-unplaced', converting: true },
      { setting: 'styles/same-name' },
    ] as const;
    leftOut.addParts(parts, 'the style "Loud"', false);
    const warnings = await leftOut.warnings(new Set(), titleOf);
    expect(warnings.map(({ setting }) => setting?.id)).toEqual(['styles/same-name']);
  });
});

describe('a list of names', () => {
  it('names some, counts the rest, and joins the last with "and"', () => {
    expect(listed([], 3)).toBe('');
    expect(listed(['a'], 3)).toBe('a');
    expect(listed(['a', 'b'], 3)).toBe('a and b');
    expect(listed(['a', 'b', 'c'], 2, 5)).toBe('a, b and 3 more');
  });
});
