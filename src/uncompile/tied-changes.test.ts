/** The changes that go in, or stay out, only together. */
import { describe, expect, it } from 'vite-plus/test';
import type { ChangedFile } from './changed-files.ts';
import { tiedWith } from './tied-changes.ts';

/** A change of its own words, which can come in. */
const change = (key: string): ChangedFile['changes'][number] => ({
  key,
  words: key,
  part: 'text',
  before: `was ${key}`,
  after: `is ${key}`,
  maps: 'item',
});

/** A file that moved, with two changes. */
const MOVED: ChangedFile = {
  file: '/docs/sub/a.md',
  from: '/docs/a.md',
  changes: [change('one'), change('two')],
  lines: [],
  choices: [],
  whole: { key: 'move', comesIn: true },
  together: [],
};

const keysOf = (...asked: Parameters<typeof tiedWith>) => tiedWith(...asked).map(({ key }) => key);

describe('a file that moved', () => {
  it('leaves its changes out with its move', () => {
    expect(tiedWith([MOVED], ['move'], true)).toEqual([
      { key: 'one', why: 'The changes of a file that moved come in only with its move.' },
      { key: 'two', why: 'The changes of a file that moved come in only with its move.' },
    ]);
  });

  it('comes in with any of its changes, and stays where one of them is left out', () => {
    expect(keysOf([MOVED], ['one'], false)).toEqual(['move']);
    expect(keysOf([MOVED], ['one'], true)).toEqual([]);
    expect(keysOf([MOVED], ['move'], false)).toEqual([]);
  });

  it('that cannot come in is taken by none of its changes', () => {
    const stays = { ...MOVED, whole: { key: 'move', comesIn: false } };
    expect(keysOf([stays], ['one'], false)).toEqual([]);
  });
});

describe('the changes of a file', () => {
  it('take each other along where their lines, or a fix that is picked, hold them', () => {
    const { from: _from, whole: _whole, ...plain } = MOVED;
    const file: ChangedFile = {
      ...plain,
      changes: [change('one'), change('two'), change('three'), change('four')],
      together: [{ keys: ['one', 'two'], why: 'lines' }],
      choices: [
        {
          id: 'a',
          question: 'Which?',
          leave: 'It stays.',
          file: plain.file,
          keys: ['two', 'three'],
          fixes: [],
          answer: 'x',
        },
        {
          id: 'b',
          question: 'Which?',
          leave: 'It stays.',
          file: plain.file,
          keys: ['three', 'four'],
          fixes: [],
        },
      ],
    };
    expect(keysOf([file], ['one'], true)).toEqual(['two', 'three']);
    expect(keysOf([file], ['gone'], true)).toEqual([]);
  });
});
