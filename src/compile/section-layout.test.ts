import { describe, expect, it } from 'vite-plus/test';
import { lateSuffixParts, layoutText, prefixAlone, writesNothing } from './layout-lines.ts';
import type { LayoutLine } from './layout-lines.ts';

/** A line of plain text, or an empty paragraph for none. */
const line = (text: string): LayoutLine => (text === '' ? [] : [{ kind: 'text', text }]);
const lines = (...texts: string[]) => texts.map(line);

describe('layout prefixes and suffixes', () => {
  it('write their lines as text, a prefix alone without its closing empty paragraphs', () => {
    expect(layoutText(lines('a', '', 'b'))).toBe('a\n\nb');
    expect(prefixAlone(lines('a', '', ''))).toEqual({ text: 'a', droppedBreaks: 2 });
    expect(prefixAlone(lines('', ''))).toEqual({ text: '', droppedBreaks: 2 });
    // A paragraph whose only text is empty is an empty paragraph too.
    expect(prefixAlone([line('a'), [{ kind: 'text', text: '' }]])).toEqual({
      text: 'a',
      droppedBreaks: 1,
    });
  });

  it('write their placeholders as written, for the compile to evaluate after the replacements', () => {
    const numbered: LayoutLine = [
      { kind: 'text', text: 'Part ' },
      {
        kind: 'placeholder',
        name: 'n',
        separator: ':',
        argument: [{ kind: 'text', text: 'part' }],
        slashes: 0,
      },
    ];
    expect(layoutText([numbered, line('')])).toBe('Part <$n:part>\n');
    expect(prefixAlone([numbered, line('')])).toEqual({ text: 'Part <$n:part>', droppedBreaks: 1 });
  });

  it('write nothing with no paragraph or one empty one', () => {
    const placeholder: LayoutLine = [
      { kind: 'placeholder', name: 'title', argument: [], slashes: 0 },
    ];
    for (const written of [[], lines(''), [[{ kind: 'text', text: '' }]] as LayoutLine[]]) {
      expect(writesNothing(written)).toBe(true);
    }
    for (const written of [lines('', ''), lines('a'), [placeholder]]) {
      expect(writesNothing(written)).toBe(false);
    }
  });

  it('part a late suffix into its leading line breaks and the rest', () => {
    expect(lateSuffixParts(lines('', '```', 'x', '```', '', ''))).toEqual({
      breaks: 1,
      rest: '```\nx\n```\n\n',
      marks: [],
    });
    expect(lateSuffixParts(lines('RETURN', ''))).toEqual({
      breaks: 0,
      rest: 'RETURN\n',
      marks: [],
    });
    // Nothing but empty paragraphs: a line break fewer than it has paragraphs.
    expect(lateSuffixParts(lines('', '', ''))).toEqual({
      breaks: 2,
      rest: '',
      marks: [],
    });
  });
});
