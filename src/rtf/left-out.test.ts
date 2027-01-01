import { describe, expect, it } from 'vite-plus/test';
import { leftOut } from './left-out.ts';
import { readRichText } from './rich-text-reader.ts';

const FONTS = '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}';
const COLORS = '{\\colortbl;\\red1\\green2\\blue3;}';

/** What the reader leaves out of a document with this text, and these tables in place of the usual. */
function out(text: string, tables = FONTS + COLORS): string[] {
  const source = `{\\rtf1\\ansi${tables}\n\\pard ${text}}`;
  return leftOut(source, readRichText(source));
}

/** A field that shows this. */
const field = (result: string) => `{\\field{\\*\\fldinst{PAGE}}{\\fldrslt ${result}}}`;

describe('what the reader leaves out of RTF', () => {
  it('is nothing in text, lists, links and pictures that it takes', () => {
    const lists =
      "{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc23{\\*\\levelmarker \\{disc\\}}{\\leveltext\\leveltemplateid1\\'01\\uc0\\u8226 ;}{\\levelnumbers;}\\fi-360}{\\listname ;}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}";
    const link = '{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt here}}';
    const text = `\\ls1\\ilvl0{\\listtext\\uc0\\u8226 }One \\~ {\\b two}${link}{\\pict\\pngblip 00}\\\n`;
    expect(out(text, FONTS + COLORS + lists)).toEqual([]);
    expect(out('One', `{\\fonttbl{\\f0\\fswiss Helvetica;}}${COLORS}`)).toEqual([]);
    expect(out('One', `${FONTS}${COLORS}{\\*\\expandedcolortbl;\\cssrgb\n\\c1\\c2\\c3;}`)).toEqual(
      [],
    );
  });

  it('is nothing in RTF with no group around it', () => {
    expect(leftOut('words', readRichText('words'))).toEqual([]);
  });

  it.each([
    ['a footnote', 'One{\\footnote two}', ['\\footnote']],
    ['a group that a reader may skip', 'One{\\*\\note two}{\\* three}', ['\\note', '\\*']],
    ['a symbol with no text of its own', 'One\\|two', ['\\|']],
    ['a field with no result', '{\\field{\\*\\fldinst{PAGE}}}', ['\\field with no text']],
    [
      'a field with an empty one',
      '{\\field{\\*\\fldinst{PAGE}}{\\fldrslt }}',
      ['\\field with no text'],
    ],
    [
      'what a field says of itself',
      '{\\field\\flddirty{\\*\\fldinst{\\b PAGE}}{\\*\\datafield 00}{\\fldrslt 1}}',
      ['\\flddirty', '\\b', '\\datafield'],
    ],
  ])('names %s', (_what, text, names) => {
    expect(out(text)).toEqual(names);
  });

  it.each([
    [
      'the other name of a font',
      `{\\fonttbl{\\f0\\fswiss Helvetica{\\*\\falt Arial};}}${COLORS}`,
      ['\\falt'],
    ],
    ['a group in the table of colors', `${FONTS}{\\colortbl{\\red1;}}`, ['\\red']],
    ['the tint of a color', `${FONTS}{\\colortbl;\\red1\\ctint2;}`, ['\\ctint']],
    [
      'the name of a color, in place of its values and after them',
      `${FONTS}${COLORS}{\\*\\expandedcolortbl;\\cssrgb\\c1\\c2\\c3\\cname textColor;}`,
      ['the words in \\expandedcolortbl', '\\cname'],
    ],
    [
      'the exact color of a place with no color',
      `${FONTS}${COLORS}{\\*\\expandedcolortbl\\cssrgb\\c1;;}`,
      ['\\cssrgb'],
    ],
    [
      'the start number of a list override',
      `${FONTS}${COLORS}{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount1\\x2{\\lfolevel\\listoverridestartat\\levelstartat3}\\ls1}}`,
      ['\\x', '\\lfolevel'],
    ],
    [
      'a style of a list, and a picture and a word of its level',
      `${FONTS}${COLORS}{\\*\\listtable{\\*\\listpicture 0}{\\list{\\listlevel{\\levelpicture0}{\\leveltext\\b\\'00;}}{\\*\\liststylename x;}\\listid1}}`,
      ['\\listpicture', '\\liststylename', '\\levelpicture', '\\b'],
    ],
  ])('names %s', (_what, tables, names) => {
    expect(out('One', tables)).toEqual(names);
  });

  it('takes a picture, a letter by its number, a byte or a space as the text of a field', () => {
    for (const result of ['{\\pict 00}', '{\\b one}', '\\u8226 ', "\\'41", ' ']) {
      expect(out(field(result))).toEqual([]);
    }
  });
});
