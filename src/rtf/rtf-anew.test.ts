import { describe, expect, it } from 'vite-plus/test';
import { link, rtfDocument } from '../../test/rtf-builder.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { readRichText } from './rich-text-reader.ts';
import { rtfAnew, saysTheSame } from './rtf-anew.ts';

const HEAD = '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n\\cocoatextscaling0\\cocoaplatform0';
const COLORS = '{\\colortbl;\\red255\\green255\\blue255;}\n';
const HELVETICA = '\\f0\\fswiss\\fcharset0 Helvetica;';

/** The words of a text and the look of each, whichever way its RTF spells them. */
const runsOf = (rtf: string) =>
  readRichText(rtf).paragraphs.map(({ content, format }) => ({ content, format }));

describe('RTF written anew', () => {
  it('is the same whichever way the source spells the same text', () => {
    const plain = `${HEAD}{\\fonttbl${HELVETICA}}\n${COLORS}\\pard\\pardirnatural\n\n\\f0\\fs24 \\cf0 One\\\nTwo}`;
    const other = `${HEAD}{\\fonttbl${HELVETICA}\\f1\\fnil\\fcharset0 Menlo-Regular;}\n${COLORS}\\pard\\pardirnatural\\plain\\fs24\\f0\\cf0 One\\par \\pard\\pardirnatural\\f0 Two}`;
    expect(rtfAnew(other)).not.toBe(other);
    expect(rtfAnew(other)).toBe(rtfAnew(plain));
    expect(runsOf(rtfAnew(other))).toEqual(runsOf(other));
  });

  it('comes back as it is when it is written anew again, with its links', () => {
    const source = rtfDocument(`\\pard See ${link('scrivlnk://INTRO', 'the intro')}.`);
    const once = rtfAnew(source);
    expect(rtfAnew(once)).toBe(once);
    expect(once).toContain('scrivlnk://INTRO');
  });

  it('puts bold text that names its regular font in the bold face, which looks the same', () => {
    const fonts = '{\\fonttbl\\f0\\fswiss\\fcharset0 ArialMT;}\n';
    expect(rtfAnew(`${HEAD}${fonts}${COLORS}\\pard \\f0\\b\\fs24 \\cf0 Loud}`)).toContain(
      'Arial-BoldMT',
    );
  });

  it('keeps the font of a text with no words, and gives none to one that names none', () => {
    const menlo = '\\f0\\fnil\\fcharset0 Menlo-Regular;';
    const empty = rtfAnew(`${HEAD}{\\fonttbl${menlo}}\n${COLORS}\\pard \\f0\\fs24 }`);
    expect(empty).toContain(menlo);
    expect(rtfAnew(empty)).toBe(empty);
    expect(rtfAnew(`${HEAD}{\\fonttbl}\n${COLORS}}`)).toContain('{\\fonttbl}');
  });

  it('stops on a group whose text the reader leaves out, and names it', () => {
    const noted = `${HEAD}{\\fonttbl${HELVETICA}}\n${COLORS}\\pard \\f0\\fs24 Words{\\footnote A note}}`;
    expect(() => rtfAnew(noted)).toThrow(UnsupportedError);
    expect(() => rtfAnew(noted)).toThrow('a new write of RTF that holds \\footnote');
  });

  it('stops where the new RTF would read otherwise, as a link over the end of a table cell', () => {
    const row = '\\itap1\\trowd \\cellx4320\\cellx8640\n\\pard\\intbl\\itap1 ';
    const across =
      '{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt one\\cell two}}';
    const table = `${HEAD}{\\fonttbl${HELVETICA}}\n${COLORS}${row}\\f0\\fs24 ${across}\\cell \\row}`;
    expect(() => rtfAnew(table)).toThrow('would change the words or their look');
  });

  it('stops where the default font would be another one, and says how to go on', () => {
    const fonts =
      '{\\fonttbl\\f0\\fnil\\fcharset0 Menlo-Regular;\\f1\\fswiss\\fcharset0 Helvetica;}\n';
    const named = (number: number) =>
      `${HEAD}\\deff${number}${fonts}${COLORS}\\pard \\f1\\fs24 \\cf0 Words}`;
    expect(() => rtfAnew(named(0))).toThrow(
      'would change the default font (\\deff). Take that out of the text, or write it another way',
    );
    expect(() => rtfAnew(named(9))).not.toThrow();
  });
});

/** A text of these words, with this opening and table of colors. */
const text = (words: string, head = HEAD, colors = COLORS) =>
  `${head}{\\fonttbl${HELVETICA}}\n${colors}\\pard \\f0\\fs24 \\cf0 ${words}}`;

describe('two texts that say the same', () => {
  it('are the same whichever macOS wrote them, and whatever colors they list and do not use', () => {
    const newer = HEAD.replace('2822', '2900\\cocoasubrtf100');
    const colors = '{\\colortbl;\\red255\\green255\\blue255;\\red1\\green2\\blue3;}\n';
    expect(saysTheSame(text('One'), text('One', newer, colors))).toBe(true);
  });

  it('are not the same with another word, or another setting of the page', () => {
    expect(saysTheSame(text('One'), text('Two'))).toBe(false);
    expect(saysTheSame(text('One'), text('One', `${HEAD}\\deftab720`))).toBe(false);
  });
});
