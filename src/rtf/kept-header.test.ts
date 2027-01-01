import { describe, expect, it } from 'vite-plus/test';
import { extendsList, keptHeader } from './kept-header.ts';
import { documentTables } from './rich-text-header.ts';
import { readCutDocument } from './rich-text-reader.ts';
import type { RichDocument } from './rich-text.ts';
import { writeRtfSyntax } from './rtf-syntax.ts';

const SOURCE =
  '{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n' +
  '{\\colortbl;\\red255\\green255\\blue255;}\n\\pard\\f0\\fs24 \\cf0 words}';

/** The source's header kept for `document`, written out, or nothing. */
function kept(change: (document: RichDocument) => void = () => undefined) {
  const cut = readCutDocument(SOURCE)!;
  const document = structuredClone(cut.document);
  change(document);
  const tables = documentTables(document, 'kept');
  const header = keptHeader(cut.document, document, tables, cut.tokens.slice(0, cut.header));
  return header && writeRtfSyntax(header);
}

describe('keptHeader', () => {
  it('keeps the header as the source wrote it when the tables need nothing added', () => {
    const cut = readCutDocument(SOURCE)!;
    expect(kept()).toBe(writeRtfSyntax(cut.tokens.slice(0, cut.header)));
  });

  it("adds a font the text needs at the end of the source's font table", () => {
    const header = kept((document) => {
      const courier = { name: 'Courier', family: 'modern', charset: 0 };
      document.fonts.push(courier);
      document.paragraphs[0]!.content[0]!.format.font = courier;
    });
    expect(header).toContain('Helvetica;');
    expect(header).toContain('Courier;');
    expect(header!.indexOf('Courier')).toBeGreaterThan(header!.indexOf('Helvetica'));
  });

  it("keeps nothing when the document's settings changed", () => {
    expect(kept((document) => (document.settings.paperw = 1))).toBeUndefined();
  });
});

describe('extendsList', () => {
  it('finds a list that is another with entries added at its end', () => {
    expect(extendsList([1, 2], [1, 2, 3])).toBe(true);
    expect(extendsList([1, 2], [2, 1, 3])).toBe(false);
  });
});
