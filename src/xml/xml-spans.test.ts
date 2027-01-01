import { describe, expect, it } from 'vite-plus/test';
import { lineBreakOf, lineIndent, lineStart, openTag, xmlSpans } from './xml-spans.ts';

/** The text a span covers. */
const textOf = (source: string, { start, end }: { start: number; end: number }) =>
  source.slice(start, end);

describe('xmlSpans', () => {
  it('places each element, comment and other markup, and what each holds', () => {
    const source =
      '<?xml version="1.0"?>\n<A x="a>b"><!-- <B> --><B/><C><![CDATA[<D>]]></C>text</A>';
    const [declaration, root] = xmlSpans(source);
    expect(textOf(source, declaration!)).toBe('<?xml version="1.0"?>');
    expect(declaration!.name).toBe('');
    expect(root!.name).toBe('A');
    expect(source.slice(root!.start, root!.open)).toBe('<A x="a>b">');
    expect(source.slice(root!.close, root!.end)).toBe('</A>');
    expect(textOf(source, root!)).toBe(source.slice(source.indexOf('<A')));
    expect(root!.children.map((child) => [child.name, textOf(source, child)])).toEqual([
      ['', '<!-- <B> -->'],
      ['B', '<B/>'],
      ['C', '<C><![CDATA[<D>]]></C>'],
    ]);
    expect(root!.children[2]!.children.map((child) => textOf(source, child))).toEqual([
      '<![CDATA[<D>]]>',
    ]);
  });
});

describe('lines', () => {
  it('gives the indent before a span on its line, and none after other text', () => {
    expect(lineIndent('<A>\n \t<B/>', { start: 6 })).toBe(' \t');
    expect(lineIndent('<A><B/>', { start: 3 })).toBe('');
    expect(lineIndent('<B/>', { start: 0 })).toBe('');
  });

  it('starts a span on its own line at the line break before it, either kind', () => {
    expect(lineStart('<A>\n  <B/>', { start: 6 })).toBe(3);
    expect(lineStart('<A>\r\n  <B/>', { start: 7 })).toBe(3);
    expect(lineStart('<A>x<B/>', { start: 4 })).toBe(4);
  });

  it('gives the line break a text uses', () => {
    expect(lineBreakOf('<A>\r\n</A>')).toBe('\r\n');
    expect(lineBreakOf('<A>\n</A>')).toBe('\n');
  });
});

describe('openTag', () => {
  it('gives an open tag without its end, whether it closes itself or not', () => {
    const source = '<R><A k="v" /><B k="/"></B></R>';
    const [root] = xmlSpans(source);
    const [a, b] = root!.children;
    expect(openTag(source, a!)).toBe('<A k="v"');
    expect(openTag(source, b!)).toBe('<B k="/"');
  });
});
