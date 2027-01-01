import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { readDocumentText } from '../document/document.ts';
import { styleFormat } from '../project/project-styles.ts';
import { sampleOf } from '../edit/edit-pieces.ts';
import { addStyleFromText, redefineStyleFromText, sampleFromText } from './styles-from-text.ts';
import { heldProject } from '../../test/held-fixture.ts';

const BLANK = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'blank.scriv');

/** Two paragraphs: the first centred with a plain word and a bold one in Courier, the second empty. */
const DOCUMENT = readDocumentText(
  [
    '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2761\n',
    '{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;\\f1\\fmodern\\fcharset0 Courier;}\n',
    '{\\colortbl;\\red255\\green255\\blue255;}\n',
    '\\pard\\qc\\li720\\sa240\\pardirnatural\n',
    '\\f0\\fs24 \\cf0 plain {\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt ',
    '\\f1\\b\\fs32 bold}}\\\n',
    '\\pard\\pardirnatural\n',
    '\\f0\\b0\\fs24 \\\n',
    '}',
  ].join(''),
);

const project = () => heldProject(BLANK);

describe('a style made from the text at a place', () => {
  it('keeps the paragraph shape for a paragraph style, and no character look', () => {
    const sample = sampleOf({
      name: 'S',
      id: 'S',
      type: 'Para',
      format: sampleFromText(DOCUMENT, { paragraph: 0, offset: 0 }, 'Para', 'Centred'),
    });
    expect(sample.format).toMatchObject({ alignment: 'center', leftIndent: 720, spaceAfter: 240 });
    expect(sample.character).toEqual({});
  });

  it('keeps the look of the characters at the place for a character style, outside its link', () => {
    const format = sampleFromText(DOCUMENT, { paragraph: 0, offset: 7 }, 'Char', 'Loud');
    const { format: shape, character } = sampleOf({ name: 'L', id: 'L', type: 'Char', format });
    expect(shape).not.toHaveProperty('alignment');
    expect(character).toMatchObject({ bold: true, size: 16, font: { name: 'Courier-Bold' } });
    expect(character).not.toHaveProperty('field');
  });

  it("takes the last text's look past the end, and an empty paragraph's mark when it has none", () => {
    const end = sampleFromText(DOCUMENT, { paragraph: 0, offset: 99 }, 'Para+Char', 'End');
    expect(
      sampleOf({ name: 'E', id: 'E', type: 'Para+Char', format: end }).character,
    ).toMatchObject({ bold: true });
    const empty = sampleFromText(DOCUMENT, { paragraph: 1, offset: 0 }, 'Char', 'Empty');
    expect(sampleOf({ name: 'E', id: 'E', type: 'Char', format: empty }).character).toMatchObject({
      size: 12,
    });
  });

  it('refuses a paragraph the document does not have', () => {
    expect(() => sampleFromText(DOCUMENT, { paragraph: 5, offset: 0 }, 'Para', 'X')).toThrow(
      'The document has no paragraph 5.',
    );
  });
});

describe('New Style From Selection', () => {
  it('adds the style with its sample, font settings, shortcut and next style', async () => {
    const held = await project();
    addStyleFromText(
      held,
      DOCUMENT,
      { paragraph: 0, offset: 7 },
      {
        name: 'Loud',
        type: 'Para+Char',
        family: true,
        size: true,
        shortcut: '7',
        next: 'Loud',
      },
    );
    const made = held.styles.find(({ name }) => name === 'Loud')!;
    expect(made).toMatchObject({
      type: 'Para+Char',
      fontChange: 'Face+Size',
      shortcut: '7',
      next: made.id,
    });
    expect(styleFormat(made)).toMatchObject({
      font: 'Courier-Bold',
      size: 16,
      bold: true,
      alignment: 'center',
    });
  });

  it('gives no FontChange when the style keeps neither, and only Size when it keeps the size', async () => {
    const held = await project();
    addStyleFromText(held, DOCUMENT, { paragraph: 0, offset: 0 }, { name: 'Bare', type: 'Char' });
    addStyleFromText(
      held,
      DOCUMENT,
      { paragraph: 0, offset: 0 },
      { name: 'Sized', type: 'Char', size: true },
    );
    expect(held.styles.find(({ name }) => name === 'Bare')).not.toHaveProperty('fontChange');
    expect(held.styles.find(({ name }) => name === 'Sized')!.fontChange).toBe('Size');
  });

  it('adds nothing when a choice does not fit the style, or the name is taken', async () => {
    const held = await project();
    const before = held.styles.length;
    const place = { paragraph: 0, offset: 0 };
    expect(() =>
      addStyleFromText(held, DOCUMENT, place, { name: 'Mark', type: 'Char', next: 'Mark' }),
    ).toThrow('is a character style');
    const taken = held.styles[0]!.name;
    expect(() => addStyleFromText(held, DOCUMENT, place, { name: taken, type: 'Para' })).toThrow(
      'already',
    );
    expect(() =>
      addStyleFromText(held, DOCUMENT, place, { name: 'Keyed', type: 'Para', shortcut: '12' }),
    ).toThrow('A shortcut is one digit, or "" for none.');
    expect(held.styles).toHaveLength(before);
  });
});

describe('Redefine Style From Selection', () => {
  it('gives the style the look there, keeps its type, and takes the new name and shortcut', async () => {
    const held = await project();
    addStyleFromText(
      held,
      DOCUMENT,
      { paragraph: 1, offset: 0 },
      { name: 'Plain', type: 'Para+Char', size: true },
    );
    redefineStyleFromText(
      held,
      'Plain',
      DOCUMENT,
      { paragraph: 0, offset: 7 },
      {
        name: 'Loud',
        shortcut: '8',
        family: true,
      },
    );
    const style = held.styles.find(({ name }) => name === 'Loud')!;
    expect(style).toMatchObject({ type: 'Para+Char', shortcut: '8', fontChange: 'Face' });
    expect(styleFormat(style)).toMatchObject({
      font: 'Courier-Bold',
      bold: true,
      alignment: 'center',
    });
  });

  it('keeps the name when the sheet leaves it, and refuses a style the project lacks', async () => {
    const held = await project();
    addStyleFromText(held, DOCUMENT, { paragraph: 1, offset: 0 }, { name: 'Plain', type: 'Char' });
    redefineStyleFromText(held, 'Plain', DOCUMENT, { paragraph: 0, offset: 7 }, {});
    expect(styleFormat(held.styles.find(({ name }) => name === 'Plain')!).bold).toBe(true);
    expect(() =>
      redefineStyleFromText(held, 'Gone', DOCUMENT, { paragraph: 0, offset: 0 }, {}),
    ).toThrow('There is no style called "Gone"');
  });
});
