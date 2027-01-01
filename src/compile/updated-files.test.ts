import { describe, expect, it } from 'vite-plus/test';
import type { DriftReport } from './drift-report.ts';
import { updatedFiles } from './updated-files.ts';

const report = (more: Partial<DriftReport>): DriftReport => ({
  changes: [{ file: 'a.md', part: 'text', item: 'A', maps: 'item' }],
  conflicts: [],
  moved: [],
  newFiles: [],
  gone: [],
  trashed: [],
  ...more,
});

const wholeIn = (more: Partial<DriftReport>) =>
  updatedFiles(report(more)).map(({ file, isWhole }) => [file, isWhole]);

describe('updatedFiles', () => {
  it('names each file once, with each of its items once', () => {
    const changes: DriftReport['changes'] = [
      { file: 'a.md', part: 'title', item: 'A', maps: 'item' },
      { file: 'a.md', part: 'text', item: 'A', maps: 'item' },
      { file: 'a.md', part: 'text', item: 'B', maps: 'item' },
      { file: 'a.md', part: 'metadata', key: 'Title', maps: 'metadata' },
    ];
    expect(updatedFiles(report({ changes }))).toEqual([
      { file: 'a.md', items: ['A', 'B'], isWhole: true },
    ]);
  });

  it.each<[string, Partial<DriftReport>]>([
    ['a change stays out', { changes: [{ file: 'a.md', part: 'text', maps: 'none' }] }],
    [
      'the project holds a change otherwise',
      { changes: [{ file: 'a.md', part: 'text', item: 'A', maps: 'item', otherwise: ['x'] }] },
    ],
    ['the project changed the same text', { conflicts: [{ item: 'A', parts: ['text'] }] }],
    ['a person has to check a link', { linksLeft: ['a.md: a link'] }],
  ])('says that a file did not come in whole where %s', (_, more) => {
    expect(wholeIn(more)).toEqual([['a.md', false]]);
  });

  it('says so of a file that moved, by its items too', () => {
    const items = [{ item: 'A' }];
    const moved = [
      { file: 'b.md', items },
      { file: 'c.md', items, reasons: ['why'] },
      { file: 'd.md', items: [{ item: 'D', reasons: ['why'] }] },
    ];
    expect(wholeIn({ changes: [], moved })).toEqual([
      ['b.md', true],
      ['c.md', false],
      ['d.md', false],
    ]);
  });
});
