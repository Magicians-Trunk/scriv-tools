import { describe, expect, it } from 'vite-plus/test';
import { readRichText } from './rich-text-reader.ts';
import { writeRichText } from './rich-text-writer.ts';

/**
 * A document as Scrivener writes a link pasted with its look: the text's `\strokewidth0 \strokec2`,
 * then the link's own colour, underline and underline colour, `\cf3 \ul \ulc3 \strokec3`, as
 * Scrivener writes it.
 */
const FIELD =
  '{\\field{\\*\\fldinst{HYPERLINK "https://x.example"}}' +
  '{\\fldrslt \\cf3 \\ul \\ulc3 \\strokec3 https://x.example}}';
const LINKED = [
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822',
  '\\cocoatextscaling0\\cocoaplatform0{\\fonttbl\\f0\\froman\\fcharset0 Times-Roman;}',
  '{\\colortbl;\\red255\\green255\\blue255;\\red0\\green0\\blue0;\\red0\\green0\\blue233;}',
  '{\\*\\expandedcolortbl;;\\cssrgb\\c0\\c0\\c0;\\cssrgb\\c0\\c0\\c93333;}',
  '\\deftab720',
  '\\pard\\pardeftab720\\sa240\\partightenfactor0',
  '',
  '\\f0\\fs24 \\cf0 \\expnd0\\expndtw0\\kerning0',
  `\\outl0\\strokewidth0 \\strokec2 Tickets: ${FIELD}\\`,
  'Thanks!}',
].join('\n');

/** A document with Helvetica and one more colour around `body`. */
const cocoa = (body: string) =>
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n' +
  '{\\colortbl;\\red255\\green255\\blue255;\\red0\\green0\\blue233;}\n' +
  '{\\*\\expandedcolortbl;;\\cssrgb\\c0\\c0\\c93333;}\n' +
  `\\pard\\pardeftab720\\partightenfactor0\n\n\\f0\\fs24 \\cf0 ${body}}`;

describe('a link’s underline and its colour', () => {
  it('reads as an underline in the colour table’s third colour', () => {
    const [paragraph] = readRichText(LINKED).paragraphs;
    const link = paragraph!.content.find(({ text }) => text === 'https://x.example');
    expect(link?.format.underline).toEqual({
      style: 'ul',
      color: expect.objectContaining({ red: 0, green: 0, blue: 233 }),
    });
    expect(link?.format.stroke).toEqual({
      width: 0,
      color: expect.objectContaining({ blue: 233 }),
    });
  });

  it('writes back as Scrivener wrote it, the stroke’s colour without its width again', () => {
    expect(writeRichText(readRichText(LINKED))).toContain(`Tickets: ${FIELD}\\\nThanks!}`);
  });
});

describe('the outline of letters, each part where it changes', () => {
  it.each([
    ['a width alone', 'a \\strokewidth0 \\strokec2 b \\strokewidth-20 c\\strokewidth0  d'],
    ['a colour alone', 'a \\strokewidth0 \\strokec2 b \\strokec0 c'],
    ['an outline beside it', 'a \\outl b\\outl0  \\strokewidth0 c'],
  ])('writes %s as it was read', (_, body) => {
    expect(writeRichText(readRichText(cocoa(body)))).toBe(cocoa(body));
  });

  it('writes the outline and the width set together as one, as Scrivener writes them', () => {
    expect(writeRichText(readRichText(LINKED))).toBe(LINKED);
  });
});
