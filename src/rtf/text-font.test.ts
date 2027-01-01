import { describe, expect, it } from 'vite-plus/test';
import {
  documentRichText,
  isFormattedComment,
  newComment,
  plainDocument,
  readDocumentText,
  withFont,
  writtenRtf,
} from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { hasFont, newTextFont } from './text-font.ts';

/** The font of new text, as `fontsOf` gives it, and as a file's table and its first run write it. */
const NEW = newTextFont();
const NEW_FONT = `${NEW.font.name},${NEW.size}`;
const NEW_TABLE = String.raw`{\fonttbl\f0\fswiss\fcharset0 ${NEW.font.name};}`;
const NEW_RUN = String.raw`\f0\fs${NEW.size * 2}`;

const ARIAL = { font: { name: 'ArialMT', family: 'swiss', charset: 0 }, size: 13 };

/** The font name and size of each run of a document's text, and of the end of each paragraph. */
const fontsOf = (document: DocumentText) =>
  documentRichText(document).paragraphs.flatMap(({ marker = [], content, end }) =>
    [...marker, ...content, end].map(({ format }) => [format.font?.name, format.size]),
  );

describe('a text with no font', () => {
  it('takes the font of new text in each part, and keeps its words', () => {
    const fonted = withFont(plainDocument('One\n\nTwo — three'));
    expect(new Set(fontsOf(fonted).map(String))).toEqual(new Set([NEW_FONT]));
    expect(fonted.paragraphs.map(({ content }) => content.length)).toEqual([1, 0, 1]);
    expect(fonted.source).toContain(`${NEW_RUN} One`);
    expect(fonted.source).toContain(NEW_TABLE);
  });

  it('takes the font given, and keeps its own size and bold', () => {
    const fonted = withFont(
      readDocumentText(String.raw`{\rtf1\ansi\fs40 Big \b bold}`),
      () => ARIAL,
    );
    expect(fontsOf(fonted)).toEqual([
      ['ArialMT', 20],
      ['Arial-BoldMT', 20],
      ['Arial-BoldMT', 20],
    ]);
  });

  it('takes it in the marker of a list item', () => {
    const list = String.raw`{\rtf1\ansi{\*\listtable{\list\listid1{\listlevel\levelnfc23{\leveltext\'01\uc0\u8226 ;}{\levelnumbers;}}}}{\*\listoverridetable{\listoverride\listid1\listoverridecount0\ls1}}\pard\ls1\ilvl0{\listtext	- 	}Item}`;
    expect(new Set(fontsOf(withFont(readDocumentText(list))).map(String))).toEqual(
      new Set([NEW_FONT]),
    );
  });

  it('holds the font in its table where it has no words', () => {
    const fonted = withFont(plainDocument(''));
    expect(fonted.source).toContain(NEW_TABLE);
    expect(withFont(fonted)).toBe(fonted);
  });
});

describe('a text with a font', () => {
  const written = String.raw`{\rtf1\ansi{\fonttbl\f0\fswiss\fcharset0 ArialMT;}\f0\fs26 One}`;

  it('stays as it is', () => {
    const document = readDocumentText(written);
    expect(withFont(document)).toBe(document);
    expect(writtenRtf(document)).toBe(written);
  });

  it('keeps the header and the other parts of a text that has a font table', () => {
    const header = String.raw`{\rtf1\ansi\ansicpg1252\cocoartf2822{\fonttbl\f0\fswiss\fcharset0 Helvetica;\f1\fmodern\fcharset0 Menlo-Regular;}`;
    const first = String.raw`\f1\fs22 code\par`;
    const text = readDocumentText(String.raw`${header}${first}\plain words}`);
    const { source } = withFont(text);
    expect(source.slice(0, `${header}${first}`.length)).toBe(`${header}${first}`);
    expect(source).toContain(String.raw`${NEW_RUN} words`);
  });

  it('keeps it, and gives one to each part that has none', () => {
    const mixed = String.raw`{\rtf1\ansi{\fonttbl\f0\fmodern\fcharset0 Menlo-Regular;}before {\f0\fs22 code} after}`;
    expect(fontsOf(withFont(readDocumentText(mixed))).map(String)).toEqual([
      NEW_FONT,
      'Menlo-Regular,11',
      NEW_FONT,
      NEW_FONT,
    ]);
  });

  it('has one also where only its words name it', () => {
    const rich = documentRichText(readDocumentText(written));
    expect(hasFont({ ...rich, fonts: [] })).toBe(true);
  });
});

/** A comment that says an RTF. */
const says = (rtf: string) => ({ ...newComment('C', '', false), text: readDocumentText(rtf) });

describe("a comment's own formatting", () => {
  it('is none for lines in one font, before a save and after it', () => {
    const comment = newComment('C', 'One\nTwo', false);
    expect(isFormattedComment(comment)).toBe(false);
    expect(isFormattedComment({ ...comment, text: withFont(comment.text) })).toBe(false);
    expect(isFormattedComment(newComment('C', '', false))).toBe(false);
  });

  it('is a look, a second size, or the shape of a paragraph', () => {
    expect(isFormattedComment(says(String.raw`{\rtf1\ansi\b Bold}`))).toBe(true);
    const courier = String.raw`{\rtf1\ansi{\fonttbl\f0\fmodern\fcharset0 Courier;}\f0\fs24 One}`;
    expect(isFormattedComment(says(courier))).toBe(true);
    expect(isFormattedComment(says(String.raw`{\rtf1\ansi\fs56 Big}`))).toBe(true);
    expect(isFormattedComment(says(String.raw`{\rtf1\ansi\fs24 One \fs40 two}`))).toBe(true);
    expect(isFormattedComment(says(String.raw`{\rtf1\ansi\pard\qc Centred}`))).toBe(true);
  });
});
