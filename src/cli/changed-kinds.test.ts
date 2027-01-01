import { expect, it } from 'vite-plus/test';
import { classLines } from './class-report.ts';

it('lists each kind of change in plain words, with its files and a place before and after', () => {
  const lines = classLines({
    files: [],
    unmatched: [],
    severalFit: [],
    ignored: [],
    changedKinds: [
      {
        kind: 'wraps',
        says: 'Lines join.',
        keepsMeaning: true,
        files: ['a.md', 'b.md'],
        example: { file: 'a.md', was: 'one\ntwo', now: 'one two' },
      },
      { kind: 'lostLinks', says: 'A link goes.', keepsMeaning: false, files: ['c.md'] },
    ],
  });
  expect(lines).toEqual([
    'How files change when they come in and the compile writes them again, with no edit:',
    '  2 files: Lines join. The meaning stays the same.',
    '    In a.md:',
    '    - one',
    '    - two',
    '    + one two',
    '  1 file: A link goes.',
  ]);
});
