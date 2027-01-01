import { describe, expect, it } from 'vite-plus/test';
import { markup, text } from '../compile/output.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { listItemNodes, unconvertedMarker, writtenLevel } from './list-items.ts';

/** A built paragraph of plain text, with a heading's prefix opened in it when given. */
function built(prefix?: string): BuiltParagraph {
  const openedPrefix = prefix === undefined ? undefined : markup(prefix);
  return {
    nodes: openedPrefix ? [openedPrefix, text('item')] : [text('item')],
    deleted: false,
    open: { paragraph: undefined, character: undefined },
    suffixesBefore: [],
    leftAsWritten: [],
    ...(openedPrefix && { openedPrefix }),
  };
}

/** The marker of an item that shows this one, in the format of a bullet. */
const shown = (marker: string) => listItemNodes({ level: 0, marker, format: 23 }, built(), [])[0];

describe('listItemNodes', () => {
  it('numbers each level through a run, and starts over where the kind changes', () => {
    const levels: { numbered: boolean; count: number }[] = [];
    const numbered = { level: 0, marker: '1.', format: 0 };
    expect(listItemNodes(numbered, built(), levels)[0]).toEqual(markup('1. '));
    expect(listItemNodes(numbered, built(), levels)[0]).toEqual(markup('2. '));
    const bullet = { level: 1, marker: '•', format: 23 };
    expect(listItemNodes(bullet, built(), levels)[0]).toEqual(markup('    * '));
    expect(listItemNodes({ ...bullet, counted: true }, built(), levels)[0]).toEqual(
      markup('    1. '),
    );
  });

  it('numbers an item in the format of a bullet that shows a number, and no letter alone', () => {
    expect(['1.', 'a)', 'o', '•'].map(shown)).toEqual([
      markup('1. '),
      markup('1. '),
      markup('* '),
      markup('* '),
    ]);
  });

  it("writes the item's own marker in place of a heading's prefix that starts on it", () => {
    const nodes = listItemNodes({ level: 0, marker: '•', format: 23 }, built('# '), []);
    expect(nodes).toEqual([markup('* •\t'), text('item')]);
  });

  it('stops on an item with no list definition, or a level with no marker', () => {
    expect(() => listItemNodes({ level: 0, marker: '' }, built(), [])).toThrow(
      'a list item with no list definition',
    );
    expect(() => listItemNodes({ level: 0, marker: '', format: 255 }, built(), [])).toThrow(
      'a list level with no marker',
    );
  });
});

/** The markers of these items, in one run. */
function written(...items: [level: number, format: number][]) {
  const levels: { numbered: boolean; count: number }[] = [];
  return items.map(
    ([level, format]) => listItemNodes({ level, marker: '', format }, built(), levels)[0],
  );
}

describe('listItemNodes, in a run that starts on an inner item', () => {
  it('counts that item once at each level above it', () => {
    expect(written([1, 0], [0, 0])).toEqual([markup('    1. '), markup('2. ')]);
    expect(written([2, 0], [1, 0], [0, 0])).toEqual([
      markup('        1. '),
      markup('    2. '),
      markup('2. '),
    ]);
  });

  it('starts at 1 above items of the other kind', () => {
    expect(written([1, 23], [0, 0])).toEqual([markup('    * '), markup('1. ')]);
  });
});

describe('writtenLevel', () => {
  it('is the level of the item, in no list style', () => {
    expect(writtenLevel(1)).toBe(1);
    expect(writtenLevel(1, [])).toBe(1);
  });

  it('goes no deeper than the levels of a list style', () => {
    expect(writtenLevel(0, ['{disc}'])).toBe(0);
    expect(writtenLevel(2, ['{disc}'])).toBe(0);
    expect(writtenLevel(2, ['{disc}', '{circle}'])).toBe(1);
  });

  it.each(['marker', '4'] as const)(
    'is the level of the item, with an indent of %s',
    (listIndent) => {
      expect(writtenLevel(1, ['{disc}'], { listIndent })).toBe(1);
    },
  );
});

describe('unconvertedMarker', () => {
  it('writes the marker between tabs, at each level', () => {
    expect(unconvertedMarker({ level: 0, marker: '•' })).toEqual(markup('\t•\t'));
    expect(unconvertedMarker({ level: 1, marker: '◦' })).toEqual(markup('\t◦\t'));
  });
});
