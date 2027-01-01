import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { readDocumentText } from '../document/document.ts';
import { openInMemory } from './project.ts';
import type { ProjectStyle, StyleType } from './project-styles.ts';
import { styleDetails } from './style-details.ts';
import type { StyleDetails } from './style-details.ts';

/** Scrivener's own stylesheet, from the check-editor fixture, read once. */
const { dir, held } = heldFixture('check-editor.scriv');
const sheet = (await openInMemory(dir, held())).styles;
const scrivenerStyle = (name: string) => sheet.find((style) => style.name === name)!;

/** A style of a type, whose sample is this RTF body after a colour table of red and pale yellow. */
const style = (type: StyleType, body: string): ProjectStyle => ({
  name: 'Sample',
  id: 'SAMPLE',
  type,
  format: readDocumentText(
    `{\\rtf1\\ansi{\\fonttbl\\f0\\fswiss Helvetica;}{\\colortbl;\\red255\\green0\\blue0;\\red255\\green255\\blue204;}${body}}`,
  ),
});

/** What a style sets when it sets none of the details. */
const NONE: StyleDetails = {
  tabStops: undefined,
  kerning: undefined,
  baseline: undefined,
  underline: false,
  strikethrough: false,
  color: undefined,
  highlight: undefined,
  outline: false,
  shadow: false,
};

describe('styleDetails', () => {
  it("reads the tab stops of Scrivener's paragraph styles, and no character adornments", () => {
    expect(styleDetails(scrivenerStyle('Block Quote'))).toEqual({
      ...NONE,
      tabStops: [
        { points: 36, alignment: 'left' },
        { points: 54, alignment: 'left' },
        { points: 72, alignment: 'left' },
      ],
    });
  });

  it("reads the colour of Scrivener's paragraph and character styles", () => {
    expect(styleDetails(scrivenerStyle('Bullet List'))).toEqual({
      ...NONE,
      tabStops: [
        { points: 11, alignment: 'left' },
        { points: 36, alignment: 'left' },
      ],
      color: '#000000',
    });
  });

  it('reads the tab stops of a paragraph style, with how each lines up', () => {
    const tabbed = style('Para', '\\pard\\tx720\\tqr\\tx1440\\tqc\\tx2160\\tqdec\\tx2880\\f0 text');
    expect(styleDetails(tabbed).tabStops).toEqual([
      { points: 36, alignment: 'left' },
      { points: 72, alignment: 'right' },
      { points: 108, alignment: 'center' },
      { points: 144, alignment: 'decimal' },
    ]);
  });

  it("reads a character style's kerning, baseline, lines, colours, outline and shadow", () => {
    const adorned = style(
      'Char',
      '\\pard\\tx720\\f0\\cf1\\highlight2\\ul\\strike\\outl\\shad\\expnd-4\\expndtw-20\\kerning1\\super\\up4 text',
    );
    expect(styleDetails(adorned)).toEqual({
      tabStops: undefined,
      kerning: { kerns: true, spacing: -1 },
      baseline: { script: 'super', points: 2 },
      underline: true,
      strikethrough: true,
      color: '#ff0000',
      highlight: '#ffffcc',
      outline: true,
      shadow: true,
    });
  });

  it('reads kerning turned off, a lowered baseline, a background and a stroke', () => {
    const plain = style('Para+Char', '\\pard\\f0\\cb2\\strokewidth20\\kerning0\\dn6 text');
    expect(styleDetails(plain)).toEqual({
      ...NONE,
      kerning: { kerns: false, spacing: 0 },
      baseline: { points: -3 },
      highlight: '#ffffcc',
      outline: true,
    });
  });

  it('reads a subscript at the baseline, and a sample with no text', () => {
    expect(styleDetails(style('Char', '\\pard\\f0\\sub text')).baseline).toEqual({
      script: 'sub',
      points: 0,
    });
    expect(styleDetails(style('Char', '\\pard\\f0\\nosupersub\\cf0 text'))).toEqual(NONE);
    expect(styleDetails(style('Para+Char', ''))).toEqual(NONE);
  });
});
