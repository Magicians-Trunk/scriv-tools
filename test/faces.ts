import { expect } from 'vite-plus/test';
import { documentInFaces } from '../src/rtf/font-faces.ts';
import { same } from '../src/rtf/rich-text.ts';
import type { RichDocument } from '../src/rtf/rich-text.ts';

/** The document with its bold and italic in their faces, and the fonts `read` lists. */
const inFaces = (document: RichDocument, read: RichDocument): RichDocument => ({
  ...documentInFaces(document, read.fonts),
  fonts: read.fonts,
});

/** The fonts a document's text is in: its markers', its runs' and its paragraph marks'. */
const fontsUsed = (document: RichDocument) =>
  document.paragraphs.flatMap((paragraph) =>
    [...(paragraph.marker ?? []), ...paragraph.content, paragraph.end].flatMap(({ format }) =>
      format.font ? [format.font] : [],
    ),
  );

/** The fonts `read` lists that neither its text is in nor `document` lists. */
const strayFonts = (read: RichDocument, document: RichDocument) =>
  read.fonts.filter(
    (font) => ![...fontsUsed(read), ...document.fonts].some((known) => same(known, font)),
  );

/**
 * Whether RTF read back is the document it was written from: the same, but that its bold and
 * italic are in their faces, and that its font table lists no font but those its text is in and
 * those the document lists, as a rewrite keeps its source's table.
 */
export function readsAs(read: RichDocument, document: RichDocument): boolean {
  return (
    strayFonts(read, document).length === 0 && same(inFaces(read, read), inFaces(document, read))
  );
}

/** Expects RTF read back to be the document it was written from, as `readsAs` has it. */
export function expectReadsAs(read: RichDocument, document: RichDocument): void {
  expect(strayFonts(read, document)).toEqual([]);
  expect(inFaces(read, read)).toEqual(inFaces(document, read));
}
