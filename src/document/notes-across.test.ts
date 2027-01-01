import { describe, expect, it } from 'vite-plus/test';
import type { MarkupNode } from '../rtf/markup.ts';
import type { Grouped, GroupedCell } from './grouping.ts';
import { notesAcross } from './notes-across.ts';

const words = (text: string): MarkupNode => ({ kind: 'text', text, format: {} });

/** A link to a comment, on these words. */
const note = (id: string, text: string): MarkupNode => ({
  kind: 'link',
  target: { kind: 'comment', id },
  content: [words(text)],
});

/** The end of a paragraph style, which writes nothing. */
const ends: MarkupNode = {
  kind: 'style',
  scope: 'paragraph',
  index: 0,
  closing: true,
  source: '<!$Scr_Ps::0>',
  format: {},
};

const line = (...content: MarkupNode[]): Grouped<MarkupNode[]> => ({ content });

const item = (...content: MarkupNode[]): Grouped<MarkupNode[]> => ({
  content,
  list: { level: 0, marker: '•' },
});

const cell = (...paragraphs: MarkupNode[][]): GroupedCell<MarkupNode[]> => ({
  paragraphs,
  indices: [],
  alignment: 'left',
  merge: 'none',
});

const row = (...cells: GroupedCell<MarkupNode[]>[]): Grouped<MarkupNode[]> => ({
  content: [],
  row: cells,
});

const ALL = { lists: true, cells: true };
const NONE = { lists: false, cells: false };

/** The part that each of these nodes has. */
function partsOf(
  paragraphs: Grouped<MarkupNode[]>[],
  nodes: MarkupNode[],
  converts: Parameters<typeof notesAcross>[1] = ALL,
) {
  const parts = notesAcross(paragraphs, converts);
  return nodes.map((node) => parts.get(node));
}

const OPENS = { opens: true, closes: false };
const INSIDE = { opens: false, closes: false };
const CLOSES = { opens: false, closes: true };
const WHOLE = { opens: true, closes: true };

describe('a link to a comment that runs across paragraphs', () => {
  const one = note('C', 'one');
  const two = note('C', 'two');
  const three = note('C', 'three');

  it('is one note from its first paragraph to its last, past the ends of styles', () => {
    const paragraphs = [line(words('a '), one, ends), line(ends, two), line(three, words(' b'))];
    expect(partsOf(paragraphs, [one, two, three])).toEqual([OPENS, INSIDE, CLOSES]);
  });

  it('is a note of its own where text or another note comes between, or it ends the text', () => {
    const other = note('D', 'other');
    expect(partsOf([line(one, words(' a')), line(two)], [one, two])).toEqual([
      undefined,
      undefined,
    ]);
    expect(partsOf([line(one), line(other)], [one, other])).toEqual([undefined, undefined]);
    expect(partsOf([line(one), line()], [one])).toEqual([undefined]);
  });

  it('is on the last list item alone, where the compile converts lists', () => {
    const paragraphs = [item(one), item(two), item(three)];
    expect(partsOf(paragraphs, [one, two, three])).toEqual([INSIDE, INSIDE, WHOLE]);
    expect(partsOf(paragraphs, [one, two, three], NONE)).toEqual([OPENS, INSIDE, CLOSES]);
  });

  it('is on the last cell alone, and apart in each cell of a table that is not converted', () => {
    const paragraphs = [row(cell([one]), cell([two])), line(three)];
    expect(partsOf(paragraphs, [one, two, three])).toEqual([INSIDE, INSIDE, WHOLE]);
    expect(partsOf(paragraphs, [one, two, three], NONE)).toEqual([undefined, undefined, undefined]);
  });
});
