import { describe, expect, it } from 'vite-plus/test';
import { DOCUMENT_WORDS, inHeader } from './header-words.ts';
import { readRtfSyntax } from './rtf-syntax.ts';
import type { RtfToken } from './rtf-syntax.ts';

/** The tokens of a document group's RTF. */
function tokensOf(rtf: string): RtfToken[] {
  const [document] = readRtfSyntax(rtf);
  if (document?.kind !== 'group') {
    throw new Error('The RTF has no document group.');
  }
  return document.tokens;
}

describe('inHeader', () => {
  it('takes settings, tables and new lines into the header, and nothing of the text', () => {
    const tokens = tokensOf(
      '{\\rtf1\\ansi\\uc0{\\fonttbl\\f0 Helvetica;}\n{\\*\\other}\\pard words}',
    );
    expect(tokens.map(inHeader)).toEqual([true, true, true, true, true, false, false, false]);
  });
});

describe('DOCUMENT_WORDS', () => {
  it("holds the words of a document's settings, and no word of its text", () => {
    expect(DOCUMENT_WORDS.has('paperw')).toBe(true);
    expect(DOCUMENT_WORDS.has('pard')).toBe(false);
  });
});
