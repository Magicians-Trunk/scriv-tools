import { describe, expect, it } from 'vite-plus/test';
import { paragraphPutIn } from '../../test/paragraph-put-in.ts';
import { readRichText } from './rich-text-reader.ts';
import { rewriteRichText } from './rich-text-rewrite.ts';
import { writeRichText } from './rich-text-writer.ts';

/** A document with a font in the document's page, one in GB2312 and one in an unknown page. */
const chinese = (body: string) =>
  `{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0\\fnil\\fcharset0 Helvetica;\\f1\\fnil\\fcharset134 STSong;\\f2\\fnil\\fcharset99 Odd;}\n${body}}`;

/** The header of `chinese`. */
const CHINESE_HEADER = chinese('').slice(0, -1);

describe("a font's code page", () => {
  it("reads a list marker's bytes as that page's characters", () => {
    const { paragraphs } = readRichText(
      chinese(String.raw`{\listtext\f1 \'b3\'f3}\f0 a\
`),
    );
    expect(paragraphs[0]?.marker?.map(({ text }) => text).join('')).toBe('\u4E11');
  });

  it("keeps the document's page in a font of its own or an unknown one", () => {
    const { paragraphs } = readRichText(chinese(String.raw`\f0 \'e9\f2 \'e9`));
    expect(paragraphs[0]?.content.map(({ text }) => text).join('')).toBe('éé');
  });

  it("reads a raw 0xDC as Scrivener does, U, and an escaped one as the page's Ü", () => {
    const { paragraphs } = readRichText(chinese(`\\f0 \u00dcberblick \\'dcberblick`));
    expect(paragraphs[0]?.content.map(({ text }) => text).join('')).toBe('Uberblick Überblick');
  });

  it("reads raw bytes past ASCII in the document's page, as their escapes read", () => {
    const { paragraphs } = readRichText(chinese(`\\f0 \u0080 \u0093a\u0094 \u00e9 \\'80`));
    expect(paragraphs[0]?.content.map(({ text }) => text).join('')).toBe(
      '\u20ac \u201ca\u201d \u00e9 \u20ac',
    );
  });

  it("reads raw bytes in a font's own single-byte page, a 0xDC there as the page's", () => {
    const { paragraphs } = readRichText(
      `{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0\\fnil\\fcharset238 Arial CE;}\n\\f0 \u00c8 \u00dc \\'c8}`,
    );
    expect(paragraphs[0]?.content.map(({ text }) => text).join('')).toBe('\u010c \u00dc \u010c');
  });

  it('keeps one character a raw byte in a two-byte page, which an edit in place counts on', () => {
    const { paragraphs } = readRichText(chinese(`\\f1 \u00b3\u00f3 \u00dc`));
    expect(paragraphs[0]?.content.map(({ text }) => text).join('')).toBe('\u00b3\u00f3 U');
  });

  it('writes raw bytes back as they were', () => {
    const { document, written, read } = paragraphPutIn(chinese(`\\f0 \u0093a\u0094 b`), 0);
    expect(read).toEqual(document);
    expect(written).toBe(`${CHINESE_HEADER}Put in.\\\n\\f0 \u0093a\u0094 b}`);
  });

  it('skips the bytes that stand in for a character', () => {
    const { paragraphs } = readRichText(chinese(String.raw`\f1\uc2 \u19985 \'b3\'f3 a`));
    expect(paragraphs[0]?.content[0]?.text).toBe('\u4E11 a');
  });

  it("writes text in its font's own page, or as \\u where the page has no byte for it", () => {
    const cyrillic = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl\f0\fnil\fcharset204 Odd;}` + '\n';
    const document = readRichText(`${cyrillic}\\f0 a}`);
    document.paragraphs[0]!.content[0]!.text = 'Жé';
    const written = writeRichText(document);
    expect(written).toContain(String.raw`\'c6\uc0\u233 `);
    expect(readRichText(written).paragraphs[0]?.content[0]?.text).toBe('Жé');
    const chineseText = readRichText(chinese(String.raw`\f1 a`));
    chineseText.paragraphs[0]!.content[0]!.text = 'é丑';
    const twoByte = writeRichText(chineseText);
    expect(twoByte).toContain(String.raw`\uc0\u233 \u19985 `);
    expect(readRichText(twoByte).paragraphs[0]?.content[0]?.text).toBe('é丑');
  });

  it('changes text in place in its font’s own page', () => {
    const cyrillic = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl\f0\fnil\fcharset204 Odd;}` + '\n';
    const source = `${cyrillic}\\f0 one two three four five}`;
    const document = readRichText(source);
    document.paragraphs[0]!.content[0]!.text = 'one two Ж four five';
    const written = rewriteRichText(source, document);
    expect(written).toContain(String.raw`two \'c6 four`);
    expect(readRichText(written).paragraphs[0]?.content[0]?.text).toBe('one two Ж four five');
  });

  it('reads and writes a font’s name and a list’s past ASCII, in its own page or as \\u', () => {
    const document = readRichText(
      chinese(String.raw`\f2 a`).replace('Odd;', String.raw`\uc1\u12498 ?ra\'e9;`),
    );
    expect(document.fonts.map(({ name }) => name)).toEqual(['Helvetica', 'STSong', 'ヒraé']);
    expect(document.fonts[2]!.other).toBeUndefined();
    document.lists = [{ id: 1, hybrid: false, name: 'リスト', levels: [] }];
    const written = writeRichText(document);
    expect(written).toContain(String.raw`\f0\fnil\fcharset99 \uc0\u12498 ra\'e9;`);
    expect(written).toContain(String.raw`{\listname \uc0\u12522 \u12473 \u12488 ;}`);
    const read = readRichText(written);
    expect(read.fonts.map(({ name }) => name)).toEqual(['ヒraé']);
    expect(read.lists[0]!.name).toBe('リスト');
  });

  it('reads grouped font entries, each `\\uc` ending with its group, and a name’s bytes in its page', () => {
    const { fonts } = readRichText(
      String.raw`{\rtf1\ansi{\fonttbl{\f0\fnil\fcharset204 \uc0\u-3 \'c6;}{\f1\fnil\fcharset0 \u1046 ?x;}}\f0 a}`,
    );
    expect(fonts.map(({ name }) => name)).toEqual(['\uFFFD\u0416', '\u0416x']);
  });

  it('reads a symbol in a list’s name, as it writes it', () => {
    const document = readRichText(chinese(String.raw`\f0 a`));
    document.lists = [{ id: 1, hybrid: false, name: 'a{b}', levels: [] }];
    const written = writeRichText(document);
    expect(written).toContain(String.raw`{\listname a\{b\};}`);
    expect(readRichText(written).lists[0]!.name).toBe('a{b}');
  });

  it('reads a list’s name without the words and groups in it', () => {
    const { lists } = readRichText(
      String.raw`{\rtf1\ansi{\fonttbl\f0\fnil Helvetica;}{\*\listtable{\list\listtemplateid1{\listname \b {\*\x}na\b0 me;}\listid1}}\f0 a}`,
    );
    expect(lists[0]!.name).toBe('name');
  });

  it('writes the same text back', () => {
    const source = chinese(String.raw`\f1 \'b3\'f3 a`);
    const putIn = paragraphPutIn(source, 0);
    expect(putIn.read).toEqual(putIn.document);
    expect(putIn.written).toBe(`${CHINESE_HEADER}Put in.\\\n\\f1 \\'b3\\'f3 a}`);
    const document = readRichText(source);
    expect(readRichText(writeRichText(document)).paragraphs[0]?.content[0]?.text).toBe('\u4E11 a');
  });
});
