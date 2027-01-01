import { describe, expect, it } from 'vite-plus/test';
import { heldValues, valueChanges } from './value-compare.ts';

const text = (words: string) => ({
  source: words,
  paragraphs: [{ content: [{ kind: 'text', text: words, format: {} }] }],
});

describe('the changes between two values', () => {
  it('goes into lists of one length by place, and takes others as a whole', () => {
    expect(valueChanges({ list: [1, 2] }, { list: [1, 3] })).toEqual([
      { path: ['list', 1], was: 2, now: 3 },
    ]);
    expect(valueChanges([1], [1, 2])).toEqual([{ path: [], was: [1], now: [1, 2] }]);
  });

  it('shows rich text as its words', () => {
    expect(valueChanges(text('one'), text('two'))).toEqual([{ path: [], was: 'one', now: 'two' }]);
  });
});

describe('the values that a thing holds', () => {
  it('gives each thing of a list on its own, a list of plain values whole, and rich text as its words', () => {
    const held = {
      a: { b: 1 },
      things: [{ id: '1' }, { id: '2' }],
      size: [6, 9],
      words: text('one'),
    };
    expect(heldValues({ ...held, none: undefined, empty: [] })).toEqual([
      { path: ['a', 'b'], value: 1 },
      { path: ['things'], value: { id: '1' } },
      { path: ['things'], value: { id: '2' } },
      { path: ['size'], value: [6, 9] },
      { path: ['words'], value: 'one' },
    ]);
  });
});
