import { describe, expect, it } from 'vite-plus/test';
import { inlines, link, render, cell, row } from '../../test/document-text-input.ts';
import type { Included, Cell } from '../../test/document-text-input.ts';
import { settingLabel } from '../compile/register/setting-stop.ts';

/** The name and pane of the setting that a stop on an include gives. */
const INCLUDE = settingLabel('placeholders-pages/include-linked');

/** A document link whose whole text is `<$include>`. */
const include = (id: string) => link(`scrivlnk://${id}`, '<$include>');

describe('included documents', () => {
  const single: Included = { C: ['just C', ''], N: ['just N', ''] };

  it('put their paragraphs in place of the link, splitting the paragraph around it', async () => {
    expect(await render([inlines('before ', include('D'), ' after')])).toBe(
      'before included D\n\n* and more after',
    );
  });

  it('go inline in a footnote, paragraphs on tab-indented lines, or a table cell', async () => {
    const on = { removeFootnotes: false };
    const note = inlines('a{\\Scrv_fn=', include('N'), '\\end_Scrv_fn}');
    expect(await render([note], on, {}, single)).toBe('a[^1:just N]');
    expect(await render([note], on)).toBe('a[^1:included N\n\tand more]');
    await expect(
      render([row(cell('h')), row({ paragraphs: [inlines(include('C'))] })]),
    ).rejects.toThrow(
      `Unsupported: ${INCLUDE}: a table cell that includes more than one paragraph. No change to the project or its settings gets past this stop`,
    );
    const included: Cell = { paragraphs: [inlines(include('C'))] };
    expect(await render([row(cell('h')), row(included)], {}, {}, single)).toBe(
      '| h |\n| :----- |\n| just C |',
    );
  });

  it('keep their own styles, the styles around them open again after them', async () => {
    // A character style closing, then one opening, each the included document's own.
    const closes: Included = { D: ['<!$Scr_Cs::5>x', 'middle', '<$Scr_Cs::4>y'] };
    expect(
      await render([inlines('<$Scr_Cs::5>a ', include('D'), ' b<!$Scr_Cs::5>')], {}, {}, closes),
    ).toBe('{==a ==}x\n{==middle==}\n`y`{== b==}');
  });

  it('leave nothing when they are empty', async () => {
    const empty: Included = { E: [] };
    expect(await render([inlines('a', include('E'), 'b')], {}, {}, empty)).toBe('ab');
    const note = inlines('a{\\Scrv_fn=x', include('E'), '\\end_Scrv_fn}');
    expect(await render([note], { removeFootnotes: false }, {}, empty)).toBe('a[^1:x]');
  });

  it('keep a table at either end, with no text beside the link', async () => {
    const table: Included = { T: [row(cell('x')), 'after'] };
    expect(await render([inlines(include('T'))], {}, {}, table)).toContain('| x |');
  });

  it('join the text before a table to its first cell', async () => {
    const table: Included = { T: [row(cell('x'))] };
    expect(await render([inlines('a ', include('T'))], {}, {}, table)).toBe('a x');
  });

  it('goes in a table cell as plain text, where no table converts', async () => {
    const included: Cell = { paragraphs: [inlines(include('C'))] };
    expect(
      await render([row(cell('h'), included)], { convertLists: false }, {}, { C: ['one'] }),
    ).toBe('h\none');
  });

  it('brings a table with it as plain text, where no table converts', async () => {
    const documents = { C: ['x', row(cell('a'), cell('b')), 'y'] };
    expect(await render([include('C')], { convertLists: false }, {}, documents)).toBe('x\na\nb\ny');
  });
});
