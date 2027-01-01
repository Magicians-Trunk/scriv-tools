import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { expectReadsAs } from '../../test/faces.ts';
import { paragraphPutIn } from '../../test/paragraph-put-in.ts';
import { inFace } from './font-faces.ts';
import type { CharacterFormat, Font, RichDocument, Run } from './rich-text.ts';
import { readRichText } from './rich-text-reader.ts';
import { rewriteRichText } from './rich-text-rewrite.ts';
import { writeRichText } from './rich-text-writer.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');

const ARIAL: Font = { name: 'ArialMT', family: 'swiss', charset: 0 };

/** A document of one paragraph of these runs, with only Arial in its table, as macOS opens one. */
const arial = (runs: Run[]): RichDocument => ({
  settings: { rtf: 1, ansi: true, ansicpg: 1252, cocoartf: 2822 },
  fonts: [ARIAL],
  colors: [null],
  lists: [],
  listOverrides: [],
  paragraphs: [{ format: {}, content: runs, end: { kind: 'document', format: {} } }],
});

/** Each run's font and look, as the document reads. */
const looks = (document: RichDocument) =>
  document.paragraphs[0]!.content.map(({ text, format }) => ({
    text,
    font: format.font?.name,
    bold: format.bold,
    italic: format.italic,
  }));

/** The face a run in `font` with `look` is written in. */
const face = (font: string, look: CharacterFormat) =>
  inFace({ font: { ...ARIAL, name: font }, ...look }, []).font?.name;

/** A Cocoa document of the given version around `body`, with Helvetica its only font. */
const cocoa = (version: number, body: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\cocoartf${version}\n` +
  '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n{\\colortbl;\\red255\\green255\\blue255;}\n' +
  `\\pard\\pardeftab720\\partightenfactor0\n\n\\f0\\fs24 \\cf0 ${body}}`;

describe('the faces that Scrivener wrote for fonts with no face for a look', () => {
  const sample = fs.readFileSync(
    path.join(FIXTURES, 'sitting-results', 'text', 'faces-to-change.rtf'),
    'latin1',
  );
  const read = readRichText(sample);
  /** The face that the sample has a line of text in. */
  const written = (line: string) =>
    read.paragraphs.flatMap(({ content }) => content).find(({ text }) => text.trim() === line)!
      .format.font!.name;

  it.each([
    ['Monaco', 'Monaco'],
    ['Lucida Grande', 'LucidaGrande'],
    ['Didot', 'Didot'],
    ['Courier Prime', 'CourierPrime'],
  ])('takes the same ones for %s', (name, font) => {
    expect(face(font, { bold: true })).toBe(written(`${name} bold`));
    expect(face(font, { italic: true })).toBe(written(`${name} italic`));
    expect(face(font, { bold: true, italic: true })).toBe(written(`${name} both`));
  });

  it('reads a face as the first look that its family has it for', () => {
    expect(face('Didot-Italic', {})).toBe('Didot-Italic');
    expect(face('Didot-Italic', { italic: false })).toBe('Didot');
    expect(face('LucidaGrande-Bold', { bold: false })).toBe('LucidaGrande');
  });

  it('lists the fonts that the text uses, in the order of the text, as Scrivener does', () => {
    const { fonts } = readRichText(writeRichText({ ...read, fonts: [ARIAL, ...read.fonts] }));
    expect(fonts.map(({ name }) => name)).toEqual(read.fonts.map(({ name }) => name));
  });
});

describe('bold and italic in their faces', () => {
  it('writes bold, italic and bold italic in the font’s faces, which the table lists', () => {
    const document = arial([
      { text: 'plain ', format: { font: ARIAL } },
      { text: 'bold ', format: { font: ARIAL, bold: true } },
      { text: 'italic ', format: { font: ARIAL, italic: true } },
      { text: 'both', format: { font: ARIAL, bold: true, italic: true } },
    ]);
    const read = readRichText(writeRichText(document));
    expect(read.fonts.map((font) => font.name)).toEqual([
      'ArialMT',
      'Arial-BoldMT',
      'Arial-ItalicMT',
      'Arial-BoldItalicMT',
    ]);
    expect(looks(read)).toEqual([
      { text: 'plain ', font: 'ArialMT', bold: undefined, italic: undefined },
      { text: 'bold ', font: 'Arial-BoldMT', bold: true, italic: undefined },
      { text: 'italic ', font: 'Arial-ItalicMT', bold: undefined, italic: true },
      { text: 'both', font: 'Arial-BoldItalicMT', bold: true, italic: true },
    ]);
    expectReadsAs(read, document);
  });

  it('takes a face the table already lists, as Scrivener’s does, and lists only it', () => {
    const bold: Font = { name: 'Arial-BoldMT', family: 'nil' };
    const document = { ...arial([{ text: 'b', format: { font: ARIAL, bold: true } }]) };
    document.fonts = [ARIAL, bold];
    const read = readRichText(writeRichText(document));
    expect(read.fonts).toEqual([bold]);
    expect(read.paragraphs[0]!.content[0]!.format.font).toEqual(bold);
  });

  it('lists only the fonts its text uses, in the order it first uses them, written anew', () => {
    const helvetica: Font = { name: 'Helvetica', family: 'swiss', charset: 0 };
    const menlo: Font = { name: 'Menlo-Regular', family: 'nil', charset: 0 };
    const document = {
      ...arial([
        { text: 'a', format: { font: menlo } },
        { text: 'b', format: { font: ARIAL } },
      ]),
      fonts: [helvetica, ARIAL, menlo],
    };
    expect(writeRichText(document)).toContain(
      '{\\fonttbl\\f0\\fnil\\fcharset0 Menlo-Regular;\\f1\\fswiss\\fcharset0 ArialMT;}',
    );
  });

  it('keeps the font table of a document it rewrites, a font no text uses too', () => {
    const table = '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;\\f1\\fnil\\fcharset0 Unused;}';
    const source = `{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n${table}\n\\f0 one two three\\\nfour}`;
    const document = readRichText(source);
    document.paragraphs[0]!.content[0]!.text = 'one 2 three';
    const written = rewriteRichText(source, document);
    expect(written).toContain(table);
    expect(readRichText(written).paragraphs[0]!.content[0]!.text).toBe('one 2 three');
  });

  it('lists the face its text is in, and not the regular face no text is in', () => {
    // As Scrivener's tables list only the fonts their text names (check-editor 270EEAF4).
    const document = { ...arial([{ text: 'b', format: { font: ARIAL, bold: true } }]), fonts: [] };
    const rtf = writeRichText(document);
    expect(rtf).toContain('{\\fonttbl\\f0\\fswiss\\fcharset0 Arial-BoldMT;}');
    expect(readRichText(rtf).fonts.map((font) => font.name)).toEqual(['Arial-BoldMT']);
  });

  it('changes a face by the look it is given, and keeps what its face has otherwise', () => {
    expect(face('Arial-BoldMT', { italic: true })).toBe('Arial-BoldItalicMT');
    expect(face('Arial-BoldItalicMT', { bold: false })).toBe('Arial-ItalicMT');
    expect(face('Arial-BoldMT', { bold: false, italic: false })).toBe('ArialMT');
    expect(face('Arial-BoldMT', {})).toBe('Arial-BoldMT');
    expect(face('Helvetica', { italic: true })).toBe('Helvetica-Oblique');
    expect(face('Menlo-Regular', { bold: true })).toBe('Menlo-Bold');
    expect(face('TimesNewRomanPSMT', { bold: true })).toBe('TimesNewRomanPS-BoldMT');
    expect(face('Cousine', { bold: true })).toBe('Cousine-Bold');
    expect(face('Cousine', { italic: true })).toBe('Cousine-Italic');
    expect(face('Cousine-Bold', { italic: true })).toBe('Cousine-BoldItalic');
  });

  it('keeps a font with no face for the look, or not known, with `\\b` or `\\i` on it', () => {
    const lucida: Font = { name: 'LucidaGrande', family: 'nil', charset: 0 };
    const georgia: Font = { name: 'Georgia', family: 'roman', charset: 0 };
    const document = arial([
      { text: 'a', format: { font: lucida, italic: true } },
      { text: 'b', format: { font: georgia, bold: true } },
    ]);
    const rtf = writeRichText(document);
    expect(rtf).toContain(
      '{\\fonttbl\\f0\\fnil\\fcharset0 LucidaGrande;\\f1\\froman\\fcharset0 Georgia;}',
    );
    expect(looks(readRichText(rtf))).toEqual([
      { text: 'a', font: 'LucidaGrande', bold: undefined, italic: true },
      { text: 'b', font: 'Georgia', bold: true, italic: undefined },
    ]);
  });

  it('keeps bold on the regular face where older RTF has it, and writes the face in new text', () => {
    // Before `\cocoartf1671`, Scrivener set `\b` on the regular face, as the Short Story
    // starter's `\b Project and author name:` in Helvetica.
    const old = '\\b Project and author name:\\b0 \\\n';
    const source = cocoa(1561, `${old}kept`);
    const putIn = paragraphPutIn(source, 1);
    expect(putIn.read).toEqual(putIn.document);
    expect(putIn.written.startsWith(cocoa(1561, old).slice(0, -1))).toBe(true);
    expect(putIn.written.endsWith('kept}')).toBe(true);
    const document = readRichText(source);
    document.paragraphs[0]!.content[0]!.text = 'Project name:';
    expect(rewriteRichText(source, document)).toBe(source.replace('Project and author', 'Project'));
    const [run] = document.paragraphs[1]!.content;
    run!.format = { ...run!.format, bold: true };
    const written = rewriteRichText(source, document);
    expect(written).toContain(`\\cf0 \\b Project name:\\b0 \\\n`);
    const read = readRichText(written);
    expect(looks(read)[0]).toEqual({
      text: 'Project name:',
      font: 'Helvetica',
      bold: true,
      italic: undefined,
    });
    expect(read.paragraphs[1]!.content[0]!.format).toMatchObject({
      font: { name: 'Helvetica-Bold' },
      bold: true,
    });
    expectReadsAs(read, document);
  });

  it('writes again the faces of a document Scrivener wrote, as they are', () => {
    const file = path.join(
      FIXTURES,
      'check-editor.scriv/Files/Data/8C3996E4-5C1D-4490-96C9-F838186926CF/content.rtf',
    );
    const document = readRichText(fs.readFileSync(file, 'latin1'));
    const read = readRichText(writeRichText(document));
    expect(read.fonts).toEqual(document.fonts);
    expect(read).toEqual(document);
  });
});
