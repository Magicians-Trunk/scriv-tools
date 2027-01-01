import { describe, expect, it } from 'vite-plus/test';
import { field, STYLES } from '../../test/fixture.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

const converted = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = { convert: true });

/** Gives the format's Marked style a header level, and no text of its own. */
function leveled(format: Scrformat): void {
  bare(format);
  const marked = format.styles!.find(({ name }) => name === 'Marked')!;
  delete marked.paraPrefix;
  marked.format = field('<$Scr_H::2>Marked<!$Scr_H::2>');
}

/** A paragraph of header level 3 in no style, and one in a style that has level 2. */
const OWN = { text: `Before${PARA}<$Scr_H::3>Three words<!$Scr_H::3>${PARA}After` };
const STYLED = {
  text: `Before${PARA}<$Scr_Ps::0>Three words<!$Scr_Ps::0>${PARA}After`,
  styles: [STYLES.marked],
};

const trip = (a: Trip['a'], change: Trip['change']) =>
  roundTrip({ a, change, fixture: { compile: converted, format: leveled } });

describe('a paragraph whose header level the compile writes as hashes', () => {
  it.each([
    ['a word', ['words', 'things'], ['Before', 'Three things', 'After']],
    ['a word more', ['Three words', 'Three words more'], ['Before', 'Three words more', 'After']],
    ['the next paragraph', ['After', 'Later'], ['Before', 'Three words', 'Later']],
    ['another level', ['### ', '#### '], ['Before', 'Three words', 'After']],
    ['no level', ['### ', ''], ['Before', 'Three words', 'After']],
  ] as const)('stays in no style, and takes %s', async (_, change, text) => {
    const back = await trip(OWN, change);
    expect(back.again).toBe(back.file);
    expect(back.text).toEqual(text);
    expect(back.styles).toEqual([undefined, undefined, undefined]);
  });

  it('keeps the style that has the level, and takes new words', async () => {
    const back = await trip(STYLED, ['words', 'things']);
    expect(back.compiled).toContain('\n\n## Three words\n\n');
    expect(back.again).toBe(back.file);
    expect(back.text).toEqual(['Before', 'Three things', 'After']);
    expect(back.styles).toEqual([undefined, 'Marked', undefined]);
  });
});
