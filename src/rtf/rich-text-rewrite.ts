/**
 * Import's rewrite of a document's RTF, which keeps what it does not change as Scrivener wrote it:
 *
 * - A paragraph that still reads as its source keeps its bytes.
 * - A paragraph whose words or character formatting alone changed keeps its own RTF. Only the
 *   changed text goes out again, with the words that format it (`text-in-place.ts`). The rewrite
 *   pairs it with its source by the words they share, between the same kept paragraphs, so a
 *   paragraph put in beside it does not take its place (`pairChanged`).
 * - Anything else goes out as the writer writes it (`rich-text-writer.ts`). The header keeps
 *   the source's tables, with the entries the new text needs added at their ends.
 */
import { matches } from '../compare/diff.ts';
import { documentInFaces } from './font-faces.ts';
import { readRichText } from './rich-text-reader.ts';
import type { Cut, CutDocument } from './rich-text-reader.ts';
import { CutList } from './cut-list.ts';
import { documentTables } from './rich-text-header.ts';
import type { Tables } from './rich-text-header.ts';
import { extendsList, keptHeader } from './kept-header.ts';
import { changeFormatting, writeParagraph, writeRichText } from './rich-text-writer.ts';
import type { OpenField } from './rich-text-writer.ts';
import { same } from './rich-text.ts';
import { canonical } from './canonical.ts';
import type { Formatting, RichDocument, RichParagraph } from './rich-text.ts';
import { writeRtfSyntax } from './rtf-syntax.ts';
import type { RtfToken } from './rtf-syntax.ts';
import { joinRtf } from './rtf-text.ts';
import { restarts } from './paragraph-form.ts';
import { setFirst, withoutSet } from './set-first.ts';
import { pairChanged, retext, wordsOfRuns } from './text-in-place.ts';
import type { TextPlace } from './text-in-place.ts';

/**
 * Writes the document as RTF over its source RTF: the source's own bytes wherever the
 * document still reads as the source does, and the writer's, as macOS writes them, for what
 * changed. macOS writes the same formatting in more than one order, so a write of everything anew
 * would change bytes the document did not. Where the kept source cannot give back the document
 * (its tables changed, or the source is not the usual shape), the rewrite writes it anew, unless it
 * is unchanged.
 */
export function rewriteRichText(source: string, document: RichDocument): string {
  return rewriteIn(documentCuts, source, document);
}

/** Whether the document reads as its source RTF does, so that a rewrite gives the source. */
export const readsAsSource = (source: string, document: RichDocument): boolean =>
  isReadFrom(documentCuts, source, document);

/** Whether the source, read with its cuts, is the document. */
const isReadFrom = (cuts: CutList, source: string, document: RichDocument): boolean =>
  same(cuts.of(source)?.document ?? readRichText(source), document);

/** The documents' texts: those that a person types in. */
const documentCuts = new CutList(8);

/**
 * A document's RTF read: a copy of the one the last save wrote and read back to check it, when it
 * is that text, as it is for the next save of a document that a person types in. Else it reads it
 * now. What it keeps never changes, so the copy is the caller's to change.
 */
export function readDocumentRtf(source: string): RichDocument {
  const kept = documentCuts.held(source);
  return kept ? copied(kept.document) : readRichText(source);
}

/** A copy of a document read, all through: it is plain data, so a copy of each part is a copy. */
function copied<T>(value: T): T;
function copied(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((each: unknown) => copied(each));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(Object.entries(value).map(([key, held]) => [key, copied(held)]));
}

/** The styles' samples: a save writes every one, so it keeps more than a project has. */
export const styleCuts = new CutList(128);

/** Writes the document as {@link rewriteRichText} does, its RTF cut as kept in `cuts`. */
export function rewriteIn(cuts: CutList, source: string, document: RichDocument): string {
  // A source that reads as the document is the document as it was.
  if (isReadFrom(cuts, source, document)) {
    return source;
  }
  const cut = cuts.of(source);
  // A paragraph whose runs alone changed keeps its RTF but for them, where that reads back.
  for (const inPlace of [true, false]) {
    const kept = cut && keptRewrite(cut, document, inPlace);
    if (kept !== undefined && readsAs(cuts.of(kept)!.document, document)) {
      return kept;
    }
  }
  return writeRichText(document);
}

/**
 * Whether what the writer wrote reads as the document, with three differences allowed. Its bold and
 * italic text may be in their faces. Its font and colour tables may list, at their ends, fonts and
 * colours its text uses that the document's do not. Its paragraphs' RTF may be as macOS writes it,
 * where a change around them needs it.
 */
function readsAs(read: RichDocument, document: RichDocument): boolean {
  const { fonts, colors, ...rest } = withoutForms(documentInFaces(read, read.fonts));
  const faced = documentInFaces(document, read.fonts);
  const { fonts: wantedFonts, colors: wantedColors, ...wanted } = withoutForms(faced);
  return same(rest, wanted) && extendsList(wantedFonts, fonts) && extendsList(wantedColors, colors);
}

/** A paragraph without the form of its RTF. */
function withoutForm(paragraph: RichParagraph) {
  const { form: _, ...written } = paragraph;
  return written;
}

/** A document but for the form of its RTF, which a new write of it need not keep. */
export const withoutForms = (document: RichDocument): RichDocument => ({
  ...document,
  paragraphs: document.paragraphs.map(withoutForm),
});

/** A run of the source's tokens, and the formatting either side. */
interface Span {
  rtf: string;
  /** Whether it reads a `\u` before it sets `\uc` itself, and so needs the `\uc` of its source. */
  unicode: Unicode;
  /** Whether it starts its first paragraph's layout over itself. */
  pard: boolean;
  /** The parts of the character formatting that it sets itself before its first character. */
  sets: ReadonlySet<string>;
  start: Cut;
  end: Cut;
}

/** A span that holds whole paragraphs. */
interface Piece extends Span {
  /** Which of the source's paragraphs it holds: from `first`, `count` of them. */
  first: number;
  count: number;
  /** The token after its last. */
  last: number;
  /**
   * Where it starts over with `\pard`: that start, up to its first paragraph's text, and the
   * rest, so that paragraphs written before it can go under that one `\pard` with it.
   */
  lead?: [Span, Span];
}

/** Which of the source's paragraphs the document keeps, its pieces, and its tables. */
interface Kept {
  matched: (number | undefined)[];
  byFirst: Map<number, Piece>;
  tables: Tables;
}

/** The tokens from one cut to another, as a span. */
function spanOf(tokens: RtfToken[], start: Cut, end: Cut): Span {
  const held = tokens.slice(start.tokens, end.tokens);
  return {
    rtf: writeRtfSyntax(held),
    unicode: unicodeUse(held),
    pard: startsOver(held),
    sets: setFirst(held),
    start,
    end,
  };
}

/**
 * The piece kept from the document's paragraph `at`, when every paragraph it holds is here,
 * unchanged and in order.
 */
function keptPieceAt(
  byFirst: Map<number, Piece>,
  matched: (number | undefined)[],
  at: number,
): Piece | undefined {
  const piece = byFirst.get(matched[at] ?? -1);
  const places = piece ? matched.slice(at, at + piece.count) : [];
  const whole =
    piece !== undefined &&
    places.length === piece.count &&
    places.every((place, offset) => place === piece.first + offset);
  return whole ? piece : undefined;
}

/**
 * The source's text in pieces, each running to the next cut that ends a paragraph, and what is
 * left after the last, its tail.
 */
function cutPieces(cut: CutDocument, headerCut: Cut): { pieces: Piece[]; tail: string } {
  const { document: original, tokens, cuts } = cut;
  const pieces: Piece[] = [];
  let start = headerCut;
  // The last cut before the text of the piece's first paragraph.
  let body: Cut | undefined;
  const push = (end: Cut, count: number, to = end) => {
    const span = spanOf(tokens, start, to);
    const piece: Piece = { ...span, end, first: start.paragraphs, count, last: to.tokens };
    if (piece.pard && body) {
      piece.lead = [spanOf(tokens, start, body), spanOf(tokens, body, to)];
    }
    pieces.push(piece);
  };
  for (const place of cuts) {
    if (place.tokens <= start.tokens) {
      continue;
    }
    if (place.paragraphs === start.paragraphs) {
      body = place;
      continue;
    }
    push(place, place.paragraphs - start.paragraphs);
    [start, body] = [place, undefined];
  }
  // What follows the last cut is the last paragraph, when it has no mark ending it, or nothing.
  const count = original.paragraphs.length - start.paragraphs;
  if (count === 0) {
    return { pieces, tail: writeRtfSyntax(tokens.slice(start.tokens)) };
  }
  push(start, count, { ...start, tokens: tokens.length });
  return { pieces, tail: '' };
}

function keptRewrite(
  cut: CutDocument,
  document: RichDocument,
  inPlace: boolean,
): string | undefined {
  const { document: original, tokens, after, header, cuts } = cut;
  const tables = documentTables(document, 'kept');
  // Nothing in a header can leave a paragraph unended, so the header always ends at a cut.
  const headerCut = cuts.find((place) => place.tokens === header)!;
  const { pieces, tail } = cutPieces(cut, headerCut);

  let rtf = '';
  let formatting: Required<Formatting> = headerCut;
  // A span kept: the rewrite puts nothing before it that it sets itself, or does not read (a `\uc`
  // it reads no `\u` in, a layout its first paragraph starts over, the look of text that is gone).
  const keep = (span: Span) => {
    const skip = { unicodeSkip: formatting.unicodeSkip };
    const to = { ...span.start, ...(span.unicode === 'reads' ? {} : skip) };
    if (span.pard) {
      to.paragraph = formatting.paragraph;
    }
    to.character = withoutSet(formatting.character, to.character, span.sets);
    rtf += joinRtf(changeFormatting(formatting, to, tables), span.rtf);
    formatting = span.unicode === undefined ? { ...span.end, ...skip } : span.end;
  };
  const matched = matchParagraphs(original.paragraphs, document.paragraphs);
  const byFirst = new Map(pieces.map((piece) => [piece.first, piece]));
  const retexted = inPlace ? retextedSpans(cut, document, { matched, byFirst, tables }) : new Map();
  const keptAt = (at: number) => keptPieceAt(byFirst, matched, at);
  let open: OpenField | undefined;
  // A link goes on into the next paragraph only where that is written anew too.
  const write = (at: number) => {
    const next = keptAt(at + 1) || retexted.has(at + 1) ? undefined : document.paragraphs[at + 1];
    const written = writeParagraph(document.paragraphs[at]!, formatting, tables, { open, next });
    rtf += written.rtf;
    formatting = written.after;
    open = written.open;
  };
  // The first piece kept after the document's paragraph `from`, and where it starts.
  const keptAfter = (from: number) => {
    let at = from + 1;
    while (at < document.paragraphs.length && !keptAt(at)) {
      at += 1;
    }
    const piece = keptAt(at);
    return piece && { at, piece };
  };
  let index = 0;
  while (index < document.paragraphs.length) {
    const piece = keptAt(index);
    if (piece) {
      keep(piece);
      index += piece.count;
      continue;
    }
    const words = retexted.get(index);
    if (words) {
      keep(words);
      index += 1;
      continue;
    }
    // A list item that would start over, before a kept piece that starts over in its layout and
    // list, goes under that piece's `\pard` with what comes between, as Scrivener writes a
    // list's run of items under one.
    const { format } = document.paragraphs[index]!;
    const starts = format.list !== undefined && restarts(formatting.paragraph, format);
    const following = starts ? keptAfter(index) : undefined;
    const lead = following?.piece.lead;
    if (lead && same(format, lead[0].end.paragraph)) {
      keep(lead[0]);
      for (; index < following.at; index += 1) {
        write(index);
      }
      keep(lead[1]);
      index += following.piece.count;
    } else {
      write(index);
      index += 1;
    }
  }
  // The header goes last, with the faces that the text uses in its font table.
  const kept = keptHeader(original, document, tables, tokens.slice(0, header));
  if (kept === undefined) {
    return undefined;
  }
  return `{${writeRtfSyntax(kept)}${rtf}${tail}}${writeRtfSyntax(after)}`;
}

/**
 * The document's paragraphs whose runs alone changed from a source paragraph that is a piece of
 * its own, each as that piece with only those runs changed, by where they are in the document.
 */
function retextedSpans(
  { document: original, tokens, places }: CutDocument,
  document: RichDocument,
  { matched, byFirst, tables }: Kept,
): Map<number, Span> {
  const spans = new Map<number, Span>();
  const pairs = pairChanged(original.paragraphs, document.paragraphs, matched);
  const held = new Map<number, TextPlace[]>();
  for (const place of places) {
    held.set(place.paragraph, [...(held.get(place.paragraph) ?? []), place]);
  }
  const changed = [...pairs].flatMap(([at, first]) => {
    const piece = byFirst.get(first);
    const [was, now] = [original.paragraphs[first]!, document.paragraphs[at]!];
    return piece?.count === 1 ? [{ at, first, piece, was, now }] : [];
  });
  const words = wordsOfRuns(changed.flatMap(({ was, now }) => [...was.content, ...now.content]));
  for (const { at, first, piece, was, now } of changed) {
    const range = { from: piece.start.tokens, to: piece.last };
    const written = retext(tokens, range, held.get(first) ?? [], { was, now, words }, tables);
    if (!written) {
      continue;
    }
    const rtf = writeRtfSyntax(written);
    const [unicode, pard, sets] = [unicodeUse(written), startsOver(written), setFirst(written)];
    spans.set(at, { ...piece, rtf, unicode, pard, sets });
  }
  return spans;
}

/**
 * What tokens do with `\uc` first: read a `\u` in it, or set it. A group's own `\uc` ends with it.
 */
type Unicode = 'reads' | 'sets' | undefined;

function unicodeUse(tokens: RtfToken[]): Unicode {
  for (const token of tokens) {
    if (token.kind === 'group' && unicodeUse(token.tokens) === 'reads') {
      return 'reads';
    }
    if (token.kind !== 'control') {
      continue;
    }
    if (token.word === 'u') {
      return 'reads';
    }
    if (token.word === 'uc') {
      return 'sets';
    }
  }
  return undefined;
}

/** The words that end a paragraph, besides a backslash that ends the line. */
const PARAGRAPH_ENDS = new Set(['par', 'cell', 'nestcell']);

/**
 * Whether tokens start their first paragraph's layout over with `\pard`: a paragraph takes its
 * layout where it ends, so one that does has none from before it.
 */
function startsOver(tokens: RtfToken[]): boolean {
  for (const token of tokens) {
    if (token.kind === 'control' && token.word === 'pard') {
      return true;
    }
    const mark = token.kind === 'symbol' && (token.symbol === '\n' || token.symbol === '\r');
    if (mark || (token.kind === 'control' && PARAGRAPH_ENDS.has(token.word))) {
      return false;
    }
  }
  return false;
}

/**
 * Each of the document's paragraphs' place among the source's, where it is one of them kept in
 * order (the longest such run), else `undefined`. Each paragraph is written out once as its
 * `canonical` text, so the search compares two strings, not two paragraphs, at each of its steps.
 */
function matchParagraphs(
  source: RichParagraph[],
  document: RichParagraph[],
): (number | undefined)[] {
  const matched: (number | undefined)[] = Array.from({ length: document.length });
  for (const { a, b, length } of matches(source.map(canonical), document.map(canonical))) {
    for (let at = 0; at < length; at += 1) {
      matched[b + at] = a + at;
    }
  }
  return matched;
}
