import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { same } from './rich-text.ts';
import type { Font, RichDocument } from './rich-text.ts';
import { readRichText } from './rich-text-reader.ts';
import { rewriteRichText } from './rich-text-rewrite.ts';
import { writeRichText } from './rich-text-writer.ts';

const DATA = path.join(
  import.meta.dirname,
  '..',
  '..',
  'test',
  'fixtures',
  'check-editor.scriv',
  'Files',
  'Data',
);

/** A document's text, from its first `\\pard`, after the header it writes anew. */
const text = (rtf: string) => rtf.slice(rtf.indexOf('\\pard'));

/** Each face the check-editor fixture's documents list, by its regular face. */
const REGULAR: Record<string, string> = {
  'Arial-BoldMT': 'ArialMT',
  'Arial-ItalicMT': 'ArialMT',
  'Arial-BoldItalicMT': 'ArialMT',
  'Menlo-Bold': 'Menlo-Regular',
};

/**
 * The document with its bold and italic on the regular face, as an import gives them: the one its
 * table lists, or the face renamed where its table lists none.
 */
function onRegularFaces(document: RichDocument): RichDocument {
  const regular = (font: Font) => {
    const name = REGULAR[font.name];
    if (name === undefined) {
      return font;
    }
    return document.fonts.find((listed) => listed.name === name) ?? { ...font, name };
  };
  const copy = structuredClone(document);
  for (const paragraph of copy.paragraphs) {
    for (const run of [...(paragraph.marker ?? []), ...paragraph.content, paragraph.end]) {
      if (run.format.font) {
        run.format.font = regular(run.format.font);
      }
    }
  }
  return copy;
}

/** A Cocoa document around `body`, with Helvetica and Menlo and one more colour. */
const cocoa = (body: string) =>
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n\\cocoatextscaling0\\cocoaplatform0' +
  '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n' +
  '{\\colortbl;\\red255\\green255\\blue255;\\red0\\green0\\blue0;}\n' +
  '{\\*\\expandedcolortbl;;\\cssrgb\\c0\\c0\\c0;}\n' +
  `\\pard\\pardeftab720\\partightenfactor0\n\n\\f0\\fs24 \\cf0 ${body}}`;

describe('control words as Scrivener writes them', () => {
  it.each([
    ['8C3996E4-5C1D-4490-96C9-F838186926CF', 'bold Arial in lists'],
    ['14C845C3-2D6C-4AC5-9AF3-86D7AD6AF027', 'bold Menlo and Arial'],
    ['468852E8-91B2-47F1-BB63-172945FF0952', 'italic Arial'],
    ['A463EF26-4257-4D05-BC73-269586853451', 'italic Arial'],
    ['28E74841-E17D-4517-9F3C-68E132AD1595', 'kerning set with its expansion'],
    ['3FC735C5-AD78-4F55-A6C9-E9983FE6F91E', 'kerning set with its expansion'],
    ['A0058458-86D3-4B1F-9F16-A9CD88F7FB28', 'the direction before the alignment'],
    ['7436F1C9-3738-43D6-A665-76DD91723EC0', 'italic before bold'],
    ['270EEAF4-7CF6-44DB-98FB-306914F426A3', 'bold Arial, with no regular Arial listed'],
    ['46BEAEA4-EDE6-4DA1-8670-B18DBF30A512', 'bold Arial, with no regular Arial listed'],
    ['E2E01D27-A78F-48E2-9BB0-0DC4FC296C2F', 'bold Arial, with no regular Arial listed'],
  ])('writes anew, from the regular face, the words Scrivener wrote (%s, %s)', (id) => {
    const source = fs.readFileSync(path.join(DATA, id, 'content.rtf'), 'latin1');
    const document = onRegularFaces(readRichText(source));
    expect(same(document, readRichText(source))).toBe(false);
    expect(rewriteRichText(source, document)).toBe(source);
  });

  it.each([
    ['36C490B7-4A4B-4669-A4F8-32E6EDD39BF7'],
    ['E323D989-85F7-495D-9539-A86A8053CB24'],
    ['07282F0D-A2D9-4B6F-9772-D4B027ADD1B2'],
  ])('sets `\\uc0` before each paragraph’s first `\\u`, as Scrivener wrote %s', (id) => {
    const source = fs.readFileSync(path.join(DATA, id, 'content.rtf'), 'latin1');
    expect(source).toContain('\\uc0\\u');
    expect(text(writeRichText(readRichText(source)))).toBe(text(source));
  });

  it.each([
    ['E323D989-85F7-495D-9539-A86A8053CB24', '`\\deftab720` and `\\uc0` in its text'],
    ['68B974EC-7E92-476E-94EE-6CF0BC650C69', 'lists and `\\deftab720`'],
    ['A2622618-9204-46C7-B465-48AC29CF6241', '`\\deftab720`'],
  ])('writes anew the header Scrivener wrote, with no `\\uc0` after it (%s, %s)', (id) => {
    const source = fs.readFileSync(path.join(DATA, id, 'content.rtf'), 'latin1');
    expect(source.slice(0, source.indexOf('\\pard')).endsWith('\\uc0\n')).toBe(false);
    expect(writeRichText(readRichText(source))).toBe(source);
  });

  it('sets `\\uc0` in a marker kept in bytes before a `\\u` it has no byte for', () => {
    const document = readRichText(cocoa("{\\listtext\t\\'95\t}one"));
    expect(document.paragraphs[0]!.form?.bytes).toBe(true);
    document.paragraphs[0]!.marker![0]!.text = '\t\u25E6\t';
    const written = writeRichText(document);
    expect(written).toContain('{\\listtext\t\\uc0\\u9702 \t}one}');
    expect(readRichText(written).paragraphs[0]!.marker).toEqual(document.paragraphs[0]!.marker);
  });

  it('writes a group’s words together, with a space after it, and a line for a font', () => {
    const body =
      'a\n\\f1\\i\\b\\fs29\\fsmilli14700 b\\cf2 c\n\\f0\\i0\\b0\\fs24 \\cf0 \\ul \\ulc2 d' +
      '\\expnd0\\expndtw0\\kerning0\ne\\kerning1\\expnd-8\\expndtw-37\nf\\kerning1\\expnd0\\expndtw0 g' +
      '\\expnd0\\expndtw0\\kerning0\nh';
    // Bold italic Menlo is in its face, which the table lists second.
    const source = cocoa(body).replace(
      'Helvetica;}',
      'Helvetica;\\f1\\fnil\\fcharset0 Menlo-BoldItalic;}',
    );
    const document = readRichText(source);
    const written = writeRichText(document);
    expect(written).toContain(`\\cf0 ${body}}`);
    expect(readRichText(written).paragraphs).toEqual(document.paragraphs);
  });

  it.each([
    ['a double strike, its 1 kept', 'a\\striked1 b'],
    ['a double strike turned off in its own word', 'a\\striked1 b\\striked0 c'],
    ['a strike turned off', 'a\\strike b\\strike0 c'],
  ])('writes %s as it was read', (_, body) => {
    expect(writeRichText(readRichText(cocoa(body)))).toBe(cocoa(body));
  });

  it('writes kerning alone where no expansion was set', () => {
    const document = readRichText(cocoa('a\\kerning1 b'));
    expect(writeRichText(document)).toContain('\\cf0 a\\kerning1 b}');
  });

  it('names a list with no space before its marker, and one before text', () => {
    const list =
      '{\\*\\listtable{\\list\\listtemplateid1\\listhybrid{\\listlevel\\levelnfc23\\levelnfcn23' +
      "\\leveljc0\\leveljcn0\\levelfollow0\\levelstartat1\\levelspace360\\levelindent0{\\*\\levelmarker \\{disc\\}}{\\leveltext\\leveltemplateid1\\'01\\uc0\\u8226 ;}{\\levelnumbers;}\\fi-360\\li720\\lin720 }{\\listname ;}\\listid1}}\n" +
      '{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}\n';
    const source = cocoa(
      '\\\n\\pard\\li720\\fi-720\\pardirnatural\\partightenfactor0\n' +
        '\\ls1\\ilvl0{\\listtext\t\\uc0\\u8226 \t}one\\\n\\ls1\\ilvl0 two',
    ).replace('\\pard\\pardeftab720', `${list}\\pard\\pardeftab720`);
    const document = readRichText(source);
    expect(document.paragraphs[2]!.marker).toBeUndefined();
    const written = writeRichText(document);
    expect(written).toContain('\\ls1\\ilvl0{\\listtext\t\\uc0\\u8226 \t}one\\\n');
    expect(written).toContain('\\ls1\\ilvl0 two}');
    expect(readRichText(written).paragraphs).toEqual(document.paragraphs);
  });
});
