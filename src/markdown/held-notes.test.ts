import { describe, expect, it } from 'vite-plus/test';
import { marksInFront } from './held-notes.ts';

/** A file whose front matter holds this mark, and whose text defines the footnote with this label. */
const fileWith = (mark: string, label: string) =>
  `---\ntitle: Page${mark}\n---\n\nWords[^${label}]\n\n[^${label}]: Note\n`;

describe('marksInFront', () => {
  it.each([
    ['one word', 'note'],
    ['a no-break space', 'the\u00A0note'],
    ['an ideographic space', '\u7B2C\u3000\u4E00'],
  ])('gives a mark in front matter whose label is %s', (_, label) => {
    expect(marksInFront('a.md', fileWith(`[^${label}]`, label), '')).toEqual([`[^${label}]`]);
  });

  it('compares labels in any case, and gives no mark that was there before', () => {
    const file = fileWith('[^STRASSE]', 'stra\u00DFe');
    expect(marksInFront('a.md', file, '')).toEqual(['[^STRASSE]']);
    expect(marksInFront('a.md', file, 'Page[^strasse]')).toEqual([]);
  });

  it('gives no mark whose label holds a space of Markdown, since that is no footnote', () => {
    expect(marksInFront('a.md', fileWith('[^the note]', 'the'), '')).toEqual([]);
  });
});
