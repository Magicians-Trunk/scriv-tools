import { expect, it } from 'vite-plus/test';
import { textBytes } from '../project/files.ts';
import { newRecords } from './new-records.ts';
import { sharedRecord } from './shared-record.ts';
import { textRecord } from './text-parts.ts';
import { NO_RECORDS } from './text-records.ts';

const FILES: Record<string, Uint8Array> = {
  '/docs/whole.md': textBytes('One.\n'),
  '/docs/part.md': textBytes('One.\n\nTwo.\n'),
  '/docs/again.md': textBytes('Un.\n'),
  '/docs/lost.md': textBytes('One.\n'),
  '/docs/latin.md': new Uint8Array([0x4f, 0xe9]),
};

it('has a whole file as it is, and of any other one what the project now shares', async () => {
  let compiles = 0;
  const records = await newRecords({
    reads: { readFile: async (file: string) => FILES[file]! },
    root: '/docs',
    files: ['whole.md', 'part.md', 'again.md', 'lost.md', 'latin.md'],
    whole: ['whole.md'],
    sides: { questions: [], texts: new Map(), asRead: new Map() },
    last: NO_RECORDS,
    isPlain: false,
    compiled: async () => {
      compiles += 1;
      return new Map([
        ['part.md', 'One.\n\nZwei.\n'],
        ['again.md', 'Un.\n'],
      ]);
    },
  });
  const part = { project: 'One.\n\nZwei.\n', file: 'One.\n\nTwo.\n' };
  expect(Object.fromEntries(records)).toEqual({
    'whole.md': textRecord('whole.md', 'One.\n'),
    'part.md': sharedRecord('part.md', part, undefined, false),
    'again.md': textRecord('again.md', 'Un.\n'),
    'lost.md': '- ?',
  });
  expect(compiles).toBe(1);
});

it('takes straight and curly punctuation for the same in a compile that writes it straight', async () => {
  const records = await newRecords({
    reads: { readFile: async () => textBytes('\u201cOne.\u201d\n') },
    root: '/docs',
    files: ['a.md'],
    whole: [],
    sides: { questions: [], texts: new Map(), asRead: new Map() },
    last: NO_RECORDS,
    isPlain: true,
    compiled: async () => new Map([['a.md', '"One."\n']]),
  });
  expect(records.get('a.md')).toBe(textRecord('a.md', '\u201cOne.\u201d\n'));
});
