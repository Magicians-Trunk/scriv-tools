import { describe, expect, it } from 'vite-plus/test';
import { PARA, rtfDocument } from '../../test/rtf-builder.ts';
import { readDocumentText } from '../document/document.ts';
import { plainNeighbour, unstyledNeighbour } from './plain-neighbour.ts';

const STYLES = ['A56CAB97-8EEE-412D-ADA0-67BC5DF80823', '3C1F6B0E-2D4A-4E8B-9F17-5A6C7D8E9F01'];

/** A document of these paragraphs, whose styles are those `STYLES` lists. */
const documentOf = (...paragraphs: string[]) =>
  readDocumentText(rtfDocument(paragraphs.join(PARA)), STYLES);

/** A paragraph in the paragraph style `index`, which ends with it. */
const styled = (index: number, text: string) => `<$Scr_Ps::${index}>${text}<!$Scr_Ps::${index}>`;

describe('plainNeighbour', () => {
  it('takes the paragraph behind of two as near', () => {
    const document = documentOf('behind', styled(0, 'here'), 'ahead');
    expect(plainNeighbour(document, 1)).toBe(document.paragraphs[0]);
  });

  it('takes the paragraph before a place just before a paragraph, as near as that one', () => {
    const document = documentOf('one', 'two', 'three');
    expect(plainNeighbour(document, 1, true)).toBe(document.paragraphs[0]);
    expect(plainNeighbour(document, 1)).toBe(document.paragraphs[1]);
  });

  it('reads a style that opens in the paragraph ahead and runs on into the one after it', () => {
    const document = documentOf(
      styled(1, 'here'),
      '<$Scr_Ps::0>opens',
      'runs on',
      '<!$Scr_Ps::0>plain',
    );
    expect(plainNeighbour(document, 0)).toBe(document.paragraphs[3]);
  });

  it('finds none in a document whose every paragraph is in a style', () => {
    const document = documentOf(styled(0, 'one'), styled(1, 'two'));
    expect(plainNeighbour(document, 2)).toBeUndefined();
  });
});

describe('unstyledNeighbour', () => {
  it('takes a paragraph whose text starts in a character style, and none in a paragraph style', () => {
    const document = documentOf('one', '<$Scr_Cs::1>two<!$Scr_Cs::1> words', styled(0, 'three'));
    expect(unstyledNeighbour(document, 3)).toBe(document.paragraphs[1]);
    expect(plainNeighbour(document, 3, true)).toBe(document.paragraphs[0]);
  });
});
