import { describe, expect, it } from 'vite-plus/test';
import { documentRtf, readAgain, readDocumentText } from '../document/document.ts';
import { PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { withUsedStyles } from './used-styles.ts';

/** A paragraph in the second listed style, with a footnote in the fourth's character style. */
const BODY =
  '<$Scr_Ps::1>Lorem ipsum{\\Scrv_fn=<$Scr_Cs::3>dolor<!$Scr_Cs::3>\\end_Scrv_fn}<!$Scr_Ps::1>';

const read = (body: string, styleIds: string[]) => readDocumentText(rtfDocument(body), styleIds);

describe('withUsedStyles', () => {
  it('lists only the styles the text uses, and numbers its markers to match', () => {
    const document = withUsedStyles(read(BODY, ['ONE', 'TWO', 'THREE', 'FOUR']));
    expect(document.styleIds).toEqual(['TWO', 'FOUR']);
    const written = documentRtf(document);
    expect(written).toContain('<$Scr_Ps::0>Lorem ipsum');
    expect(written).toContain('<$Scr_Cs::1>dolor<!$Scr_Cs::1>');
    expect(written).not.toContain('::3>');
    expect(readAgain(document).styleIds).toEqual(['TWO', 'FOUR']);
  });

  it('gives back a document that uses every style it lists as it is', () => {
    const all = read(
      `<$Scr_Ps::0>Amet<!$Scr_Ps::0>${PARA}<$Scr_Ps::2>Sed<!$Scr_Ps::2>${PARA}${BODY}`,
      ['ONE', 'TWO', 'THREE', 'FOUR'],
    );
    expect(withUsedStyles(all)).toBe(all);
  });

  it('gives back a document with a marker past the end of its list as it is', () => {
    const document = read(BODY, ['ONE', 'TWO', 'THREE']);
    expect(withUsedStyles(document)).toBe(document);
  });
});
