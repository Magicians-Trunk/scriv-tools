import { describe, expect, it } from 'vite-plus/test';
import type { Font, RichDocument } from './rich-text.ts';
import { readTableGroup } from './rich-text-tables.ts';
import { readRtfSyntax } from './rtf-syntax.ts';
import { firstWord } from './rtf-text.ts';

/** An empty document, as the reader starts one. */
const emptyDocument = (): RichDocument => ({
  settings: {},
  fonts: [],
  colors: [],
  lists: [],
  listOverrides: [],
  paragraphs: [],
});

/** Reads one group's RTF into the document as a table, and says whether it was one. */
function read(rtf: string, document: RichDocument, fontNumbers = new Map<number, Font>()) {
  const [group] = readRtfSyntax(rtf);
  if (group?.kind !== 'group') {
    throw new Error('The RTF has no group.');
  }
  return readTableGroup(firstWord(group), group, document, fontNumbers);
}

describe('readTableGroup', () => {
  it('reads the font table, with each font by its number', () => {
    const document = emptyDocument();
    const fontNumbers = new Map<number, Font>();
    expect(read('{\\fonttbl\\f3\\fswiss\\fcharset0 Helvetica;}', document, fontNumbers)).toBe(true);
    expect(document.fonts.map(({ name }) => name)).toEqual(['Helvetica']);
    expect(fontNumbers.get(3)).toBe(document.fonts[0]);
  });

  it('reads the colour table, then puts the expanded colours on its colours', () => {
    const document = emptyDocument();
    expect(read('{\\colortbl;\\red255\\green0\\blue0;}', document)).toBe(true);
    expect(read('{\\*\\expandedcolortbl;\\csgenericrgb\\c100000\\c0\\c0;}', document)).toBe(true);
    expect(document.colors).toHaveLength(2);
    expect(document.colors[1]).toEqual({
      red: 255,
      green: 0,
      blue: 0,
      expanded: { space: 'csgenericrgb', values: [100_000, 0, 0] },
    });
  });

  it('reads the list tables', () => {
    const document = emptyDocument();
    const list = '{\\list\\listtemplateid1{\\listname List;}\\listid7}';
    expect(read(`{\\*\\listtable${list}}`, document)).toBe(true);
    expect(
      read('{\\*\\listoverridetable{\\listoverride\\listid7\\listoverridecount0\\ls1}}', document),
    ).toBe(true);
    expect(document.lists).toMatchObject([{ id: 7, templateId: 1, name: 'List' }]);
    expect(document.listOverrides).toMatchObject([{ listId: 7, count: 0, override: 1 }]);
  });

  it('reads no other group', () => {
    expect(read('{\\info words}', emptyDocument())).toBe(false);
  });
});
