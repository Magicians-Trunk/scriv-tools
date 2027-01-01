import { readCutDocument, readRichText } from '../src/rtf/rich-text-reader.ts';
import type { RichDocument } from '../src/rtf/rich-text.ts';
import { rewriteRichText } from '../src/rtf/rich-text-rewrite.ts';
import { writeRtfSyntax } from '../src/rtf/rtf-syntax.ts';

/** A rewrite of a source with one paragraph put in, and the source's RTF either side of it. */
export interface PutIn {
  /** The source's document with the paragraph put in. */
  document: RichDocument;
  written: string;
  /** What `written` reads as. */
  read: RichDocument;
  /** The source's RTF up to the place of the paragraph put in, its header with it. */
  before: string;
  /** The source's RTF from the end of its header up to that place. */
  body: string;
  /** The source's RTF after that place, to its end. */
  after: string;
  /** `written` without its header, which gains the entries its new text needs. */
  writtenBody: string;
}

/** A document's RTF up to its header's end, and the places where whole paragraphs end after it. */
function headerAndPlaces(source: string) {
  const { tokens, header, cuts } = readCutDocument(source)!;
  const upTo = (count: number) => `{${writeRtfSyntax(tokens.slice(0, count))}`;
  return { header: upTo(header), upTo, places: cuts.filter((cut) => cut.tokens >= header) };
}

/**
 * The source rewritten with a plain paragraph put in at the last place, at or before its paragraph
 * `at`, where whole paragraphs end, as a table row's do. The rewrite keeps the source's RTF on
 * either side of it.
 */
export function paragraphPutIn(source: string, at: number): PutIn {
  const { header, upTo, places } = headerAndPlaces(source);
  const count = places.findLast((cut) => cut.paragraphs <= at)!.paragraphs;
  const place = places.find((cut) => cut.paragraphs === count)!;
  const document = readRichText(source);
  document.paragraphs.splice(place.paragraphs, 0, {
    format: {},
    content: [{ text: 'Put in.', format: {} }],
    end: { kind: 'paragraph', format: {} },
  });
  const written = rewriteRichText(source, document);
  const before = upTo(place.tokens);
  return {
    document,
    written,
    read: readRichText(written),
    before,
    body: before.slice(header.length),
    after: source.slice(before.length),
    writtenBody: written.slice(headerAndPlaces(written).header.length),
  };
}
