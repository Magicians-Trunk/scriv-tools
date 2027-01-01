import { describe, expect, it } from 'vite-plus/test';
import { field } from '../../test/fixture.ts';
import { layoutLeftOut } from './format-left-out.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';

/** A format with one style, F-LOUD, that `style` gives. */
const formatWith = (style: Partial<FormatStyleModel>) => ({
  styles: [{ name: 'Loud', id: 'F-LOUD', type: 'Char', ...style }],
});

/** A layout that writes titles with a suffix, and the samples of `formatting`. */
const layout = (
  formatting: SectionLayoutModel['formatting'],
  hashes?: number,
): SectionLayoutModel => ({
  name: 'L',
  id: 'L',
  include: { titles: true },
  titles: { suffix: { text: ' end' }, ...(hashes === undefined ? {} : { mmdHashCount: hashes }) },
  formatting,
});

describe('what a section layout sets that the compile goes on without', () => {
  it('is no header level and no bold text, which Scrivener writes nothing for', () => {
    const sample = { document: field(String.raw`<$Scr_H::2>{\b x}<!$Scr_H::2>`) };
    expect(layoutLeftOut(layout({ title: sample, subtitles: sample }, 0), formatWith({}))).toEqual(
      [],
    );
  });
});
