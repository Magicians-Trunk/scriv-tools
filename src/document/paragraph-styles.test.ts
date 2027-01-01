import { describe, expect, it } from 'vite-plus/test';
import { lineMarker, NO_STYLE, styleEnds } from './paragraph-styles.ts';

const format = { codeSpanStyle: 'Code', blockQuoteStyle: 'Quote', codeBlockStyle: 'Block' };

describe('styleEnds', () => {
  it("writes a style's prefix and suffix, inside backticks for a code span", () => {
    const style = { ...NO_STYLE, prefix: '<', suffix: '>' };
    expect(styleEnds({ name: 'Code', style }, format)).toEqual({ open: '`<', close: '>`' });
    expect(styleEnds({ name: 'Other', style }, format)).toEqual({ open: '<', close: '>' });
  });
});

describe('lineMarker', () => {
  it("starts a block quote's lines with > and a code block's with a tab", () => {
    expect(lineMarker('Quote', format)).toBe('> ');
    expect(lineMarker('Block', format)).toBe('\t');
    expect(lineMarker('Other', format)).toBe('');
  });
});
