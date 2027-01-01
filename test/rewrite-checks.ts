/** What a write of a text from its model must keep, for the fixtures and for Scrivener's own files. */
import { readRichText } from '../src/rtf/rich-text-reader.ts';
import { rewriteRichText } from '../src/rtf/rich-text-rewrite.ts';
import { same } from '../src/rtf/rich-text.ts';
import type { RichDocument } from '../src/rtf/rich-text.ts';
import { writeRichText } from '../src/rtf/rich-text-writer.ts';
import { readsAs } from './faces.ts';
import { paragraphPutIn } from './paragraph-put-in.ts';

/** A document but for the form of its paragraphs' RTF, which a change beside them can restate. */
export const unformed = (document: RichDocument): RichDocument => ({
  ...document,
  paragraphs: document.paragraphs.map(({ form: _form, ...rest }) => rest),
});

/**
 * Whether a text written from its model alone reads as the same model. The write gives a text with no
 * table of colors one of the automatic color alone.
 */
export function readsTheSame(source: string): boolean {
  const read = readRichText(source);
  const document = { ...read, colors: read.colors.length > 0 ? read.colors : [null] };
  return readsAs(readRichText(writeRichText(document)), document);
}

/** Whether a rewrite of a text that did not change is the text, byte for byte. */
export const staysAsItIs = (source: string): boolean =>
  rewriteRichText(source, readRichText(source)) === source;

/** Whether a rewrite keeps the RTF around a paragraph put in before the last, and what it reads as. */
export function keepsAround(source: string): boolean {
  const last = Math.max(readRichText(source).paragraphs.length - 1, 0);
  const { document, read, before, body, after, writtenBody } = paragraphPutIn(source, last);
  const kept =
    source.startsWith(before) && writtenBody.startsWith(body) && writtenBody.endsWith(after);
  // Its font table may list, at its end, the faces its text is in.
  const fonts = read.fonts.slice(0, document.fonts.length);
  return kept && same(unformed({ ...read, fonts }), unformed(document));
}
