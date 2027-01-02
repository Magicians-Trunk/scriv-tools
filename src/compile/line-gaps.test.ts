import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { inUse } from '../../test/ingested-folder.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import type { UncompiledChange } from './change-set.ts';
import { gapWords, lineGaps, withLinesNamed } from './line-gaps.ts';
import { TABLE_END } from './table-end.ts';

/** A place above a line. */
const gap = (text: string, start: number, inFile: number, written: number) => ({
  text,
  start,
  inFile,
  written,
});

describe('the places with other empty lines', () => {
  it.each([
    ['the same lines', 'a\n\nb', 'a\n\nb', []],
    ['a line more', 'a\n\nb\n\nc', 'a\n\n\nb\n\nc', [gap('b', 3, 1, 2)]],
    ['a line fewer, under a line that ends in spaces', 'a\n\nb', 'a  \nb', [gap('b', 3, 1, 0)]],
    ['a line more at the start', 'a\nb', '\na\nb', [gap('a', 0, 0, 1)]],
    ['two places', 'a\n\nb\nc\n\n\nd', 'a\nb\nc\n\nd', [gap('b', 3, 1, 0), gap('d', 9, 2, 1)]],
    ['a line with other words above', 'a\n\n2. b\n\nc', 'a\n\n1. b\n\n\nc', [gap('c', 9, 1, 2)]],
    ['a line that came beside other empty lines', 'a\n\nb', 'a\n\n\nx\n\n\nb', []],
    ['a line that went beside other empty lines', 'a\n\nx\n\nb', 'a\n\n\nb', []],
    ['a mark of a quote in the place of the line', '> a\n\nb', '> a\n> \nb', [gap('b', 5, 1, 0)]],
    ['a place past a line that came', 'a\nb\nc\n\nd', 'a\nx\nb\nc\nd', [gap('d', 7, 1, 0)]],
  ])('are found for %s', (_, now, compiled, gaps) => {
    expect(lineGaps(now, compiled)).toEqual(gaps);
  });

  it.each([
    [0, 1, 'The compile writes 1 empty line above "# B", and the file has no empty line there.'],
    [1, 2, 'The compile writes 2 empty lines above "# B", and the file has 1 empty line there.'],
  ])('say how many lines each has, for %i and %i', (inFile, written, said) => {
    expect(gapWords(gap('# B', 0, inFile, written))).toBe(said);
  });
});

/** A change that came at a place of the file, or a block that went. */
const change = (start: number | undefined, more: Partial<UncompiledChange> = {}) =>
  ({
    part: { kind: 'text', item: 'A' },
    at: 0,
    ...(start === undefined ? {} : { now: { start, end: start + 1 } }),
    ...more,
  }) satisfies UncompiledChange;

/** What each change says, beside the texts of its file. */
const said = (changes: UncompiledChange[], texts: Parameters<typeof withLinesNamed>[1]) =>
  withLinesNamed(changes, texts).map(({ otherwise }) => otherwise);

describe('the changes of a file', () => {
  const MORE = { text: 'a\n\nb\n\nc', before: 'x', after: 'a\n\n\nb\n\n\nc' };
  const [ABOVE_B, ABOVE_C] = [gap('b', 3, 1, 2), gap('c', 6, 1, 2)].map(gapWords);

  it('name each place after them', () => {
    expect(said([change(0), change(3)], MORE)).toEqual([[ABOVE_B], [ABOVE_C]]);
  });

  it('name two places after one change, and keep what it said', () => {
    expect(said([change(0, { otherwise: ['x'] })], MORE)).toEqual([['x', ABOVE_B, ABOVE_C]]);
  });

  it('name a place after a block that went', () => {
    expect(said([change(undefined)], MORE)).toEqual([[ABOVE_B, ABOVE_C]]);
  });

  it('name no place that the project had before them', () => {
    expect(said([change(0)], { ...MORE, before: 'a\n\nb\n\n\nc' })).toEqual([[ABOVE_B]]);
  });

  it('name a place beside them that the project had before too', () => {
    const had = { ...MORE, before: 'a\n\n\nb\n\nc' };
    expect(said([change(3)], had)).toEqual([[ABOVE_B, ABOVE_C]]);
  });

  it('name none where each of them stays out', () => {
    const noMapBack = [{ reason: 'compiles-otherwise' as const, steps: [] }];
    expect(said([change(0, { noMapBack })], MORE)).toEqual([undefined]);
  });

  it('name a place at the first change of a new document', () => {
    const document = { document: 0 };
    expect(said([change(0, document), change(3, document)], MORE)).toEqual([
      [ABOVE_B, ABOVE_C],
      undefined,
    ]);
  });

  it('say once why a line more stands after a table', () => {
    expect(said([change(0, { otherwise: [TABLE_END] })], MORE)).toEqual([[TABLE_END, ABOVE_C]]);
  });
});

describe('an uncompile', () => {
  it('names the line between two new lists that the compile leaves out', async () => {
    const project = await taken({ 'a.md': 'One.\n\nTwo.\n' }, undefined, inUse);
    const { leftOut, otherwise, files } = await uncompiled(project, {
      'a.md': 'One.\n\n* a\n* b\n\n1. a\n2. b\n\nTwo.\n',
    });
    expect({ leftOut, otherwise }).toEqual({
      leftOut: [],
      otherwise: [
        'The compile writes no empty line above "1. a", and the file has 1 empty line there.',
      ],
    });
    expect(await again(project)).toMatchObject({ changedItems: 0, files });
  });

  it('names a line more before the next section', async () => {
    const project = await taken({ 'a.md': '# A\n\nOne.\n\n# B\n\nEnd.\n' }, undefined, inUse);
    const { otherwise } = await uncompiled(project, { 'a.md': '# A\n\n> q\n\n# B\n\nEnd.\n' });
    expect(otherwise).toEqual([
      'The compile writes 2 empty lines above "# B", and the file has 1 empty line there.',
    ]);
  });
});
