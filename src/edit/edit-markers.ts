/**
 * Scrivener writes styles and headings as markers in the text, and they carry from one paragraph
 * to the next, so what is open at any place depends on everything before it. Every edit keeps
 * that true by one rule: it notes what is open on each side of the change, and writes the markers
 * that lead from one to the other.
 */
import type { DocumentText } from '../document/document.ts';
import { inTable } from './edit-places.ts';
import { headingTagOf } from '../rtf/markup.ts';
import type { MarkupNode, StyleMarker } from '../rtf/markup.ts';
import { same } from '../rtf/rich-text.ts';
import type { CharacterFormat, RichParagraph } from '../rtf/rich-text.ts';

/** A paragraph of a document read into markup. */
export type Paragraph = RichParagraph<MarkupNode[]>;

/** The paragraphs of a document, or of a stretch of one. */
export type Paragraphs = Pick<DocumentText, 'paragraphs'>;

/** What is open at a place in a document: each style by its index, the heading by its level. */
export interface Open {
  /** The paragraph style that is open, by its place in the document's styles, from 0. */
  paragraph?: number;
  /** The character style that is open, by its place in the document's styles, from 0. */
  character?: number;
  /** The level of the heading that is open. */
  heading?: number;
}

/** What is open after these nodes, given what was open before them. */
export function openAfter(nodes: readonly MarkupNode[], before: Open): Open {
  const open = { ...before };
  for (const node of nodes) {
    const heading = headingTagOf(node);
    if (node.kind === 'link') {
      Object.assign(open, openAfter(node.content, open));
    } else if (node.kind === 'style') {
      if (node.closing) {
        delete open[node.scope];
      } else {
        open[node.scope] = node.index;
      }
    } else if (heading?.closing) {
      delete open.heading;
    } else if (heading) {
      open.heading = heading.level;
    }
  }
  return open;
}

/**
 * What is open where paragraph `at` starts, from what is open where paragraph `from` starts. It
 * reads only the paragraphs between the two.
 */
export function openFrom(document: Paragraphs, from: number, open: Open, at: number): Open {
  return document.paragraphs
    .slice(from, at)
    .reduce((now: Open, { content }) => openAfter(content, now), open);
}

/** What is open where a paragraph starts, read from the document's start. */
export function openAt(document: Paragraphs, paragraph: number): Open {
  return openFrom(document, 0, {}, paragraph);
}

/**
 * What is open where a paragraph of a document starts, as the document stands, from a caller that
 * knows it without a read from the document's start.
 */
export type OpenAt = (paragraph: number) => Open;

/** What is open where a paragraph starts: from `opens` when a caller gives it, or else read. */
export const openWhere = (document: Paragraphs, paragraph: number, opens?: OpenAt): Open =>
  opens ? opens(paragraph) : openAt(document, paragraph);

/**
 * What is open where each paragraph from the one before `at` on starts, as an edit at `at` changes
 * them. It reads the paragraphs before those once, or takes what is open there from `opens`.
 */
export function openNear(document: Paragraphs, at: number, opens?: OpenAt): OpenAt {
  const near = Math.max(at - 1, 0);
  const open = openWhere(document, near, opens);
  return (paragraph) => openFrom(document, near, open, paragraph);
}

/** What is open where each paragraph starts, read in one pass through the document. */
export function opensAt(document: Paragraphs): Open[] {
  let open: Open = {};
  return document.paragraphs.map(({ content }) => {
    const here = open;
    open = openAfter(content, open);
    return here;
  });
}

export function styleMarker(
  scope: StyleMarker['scope'],
  index: number,
  closing: boolean,
  format: CharacterFormat,
): StyleMarker {
  const source = `<${closing ? '!' : ''}$Scr_${scope === 'paragraph' ? 'Ps' : 'Cs'}::${index}>`;
  return { kind: 'style', scope, index, closing, source, format };
}

/** The tag at one end of a heading's text. */
export const headingTag = (level: number, closing: boolean, format: CharacterFormat) => ({
  kind: 'tag' as const,
  source: `<${closing ? '!' : ''}$Scr_H::${level}>`,
  format,
});

/** The markers that lead from what is open to what should be: endings first, as Scrivener does. */
export function transition(from: Open, to: Open, format: CharacterFormat): MarkupNode[] {
  const nodes: MarkupNode[] = [];
  const heading = from.heading !== to.heading;
  if (heading && from.heading !== undefined) {
    nodes.push(headingTag(from.heading, true, format));
  }
  for (const scope of ['character', 'paragraph'] as const) {
    const ended = from[scope];
    if (ended !== undefined && ended !== to[scope]) {
      nodes.push(styleMarker(scope, ended, true, format));
    }
  }
  if (heading && to.heading !== undefined) {
    nodes.push(headingTag(to.heading, false, format));
  }
  for (const scope of ['paragraph', 'character'] as const) {
    const started = to[scope];
    if (started !== undefined && started !== from[scope]) {
      nodes.push(styleMarker(scope, started, false, format));
    }
  }
  return nodes;
}

/** What writes no text: Scrivener puts keep-with-next tags among a paragraph's opening markers. */
const isMarker = (node: MarkupNode) => node.kind === 'style' || node.kind === 'tag';

/** Whether a marker is one of those that make up what is open. */
const opensOrCloses = (node: MarkupNode) =>
  node.kind === 'style' || headingTagOf(node) !== undefined;

/** How many markers a paragraph starts with. */
export function leadingMarkers({ content }: Paragraph): number {
  const text = content.findIndex((node) => !isMarker(node));
  return text < 0 ? content.length : text;
}

/** What is open after a read of the markers a paragraph starts with, from what was open before. */
export function openBeforeText(paragraph: Paragraph, open: Open): Open {
  return openAfter(paragraph.content.slice(0, leadingMarkers(paragraph)), open);
}

/** Whether a node ends a paragraph style. */
const endsParagraphStyle = (node: MarkupNode): boolean =>
  node.kind === 'style' && node.scope === 'paragraph' && node.closing;

/**
 * Where the style of a paragraph with no text ends, which is inside it. A style that goes on from the
 * item before ends in a list item too, as it never ends at the start of the next one.
 */
export function emptyStyleEnd({ content, marker }: Pick<Paragraph, 'content' | 'marker'>): number {
  const opening = content.findIndex((node) => node.kind === 'style' && !node.closing);
  const goesOn = content.findIndex(endsParagraphStyle);
  if (marker && opening < 0 && goesOn >= 0 && content.every(isMarker)) {
    return goesOn;
  }
  const ending = content.findIndex(
    (node, at) =>
      at > opening &&
      ((node.kind === 'style' && node.closing) || headingTagOf(node)?.closing === true),
  );
  return opening >= 0 && ending >= 0 && content.every(isMarker) ? ending : content.length;
}

/**
 * What is open where a paragraph's text starts, after the markers it starts with. An empty
 * paragraph in a style holds where its text would go between that style's two ends.
 */
export function openAtText(
  document: Paragraphs,
  index: number,
  open = openAt(document, index),
): Open {
  const paragraph = document.paragraphs[index]!;
  const end = emptyStyleEnd(paragraph);
  if (end < paragraph.content.length) {
    return openAfter(paragraph.content.slice(0, end), open);
  }
  return openBeforeText(paragraph, open);
}

/**
 * Ends what does not go on from `from` to `to` at the end of a paragraph, before its mark, and
 * gives what is still open. A style normally ends at the start of the next paragraph. But a list
 * item starts with its marker, so a style that ends there would take in the marker, and with it
 * the list item's paragraph. Scrivener ends it before the mark instead. A table's first cell
 * holds no paragraph style, so a style ends before a table the same way.
 */
export function endAtParagraphEnd(
  paragraph: Paragraph,
  from: Open,
  to: Open,
  format: CharacterFormat,
): Open {
  const going: Open = {};
  for (const kind of ['paragraph', 'character', 'heading'] as const) {
    const value = from[kind];
    if (value !== undefined && value === to[kind]) {
      going[kind] = value;
    }
  }
  paragraph.content.push(...transition(from, going, format));
  return going;
}

/**
 * Leads from what is open at the end of a change to what the text after it goes on with: as the
 * markers the next paragraph starts with, or, with none after, at the end of the last. Given
 * `endAll`, what is open ends first, even what the text after it goes on with.
 */
export function join(
  document: DocumentText,
  at: number,
  from: Open,
  to: Open,
  format: CharacterFormat,
  endAll = false,
): void {
  if (same(from, to) && !endAll) {
    return;
  }
  const next = document.paragraphs[at];
  // A paragraph with no text can start a style and end it. It is in the style only with both, and the
  // end stays after where its text would go.
  const styleEnd = next && emptyStyleEnd(next);
  const endsFirst = endAll || (next && styleEnd! < next.content.length);
  const ended = endsFirst ? transition(from, {}, format) : [];
  const start = endsFirst ? {} : from;
  if (!next) {
    document.paragraphs.at(-1)?.content.push(...ended, ...transition(start, to, format));
    return;
  }
  const markers = Math.min(leadingMarkers(next), styleEnd!);
  const wanted = openAfter(next.content.slice(0, markers), to);
  const others = next.content.slice(0, markers).filter((node) => !opensOrCloses(node));
  const before = document.paragraphs[at - 1];
  // What goes in the next paragraph is in its formatting, not that of what came before it.
  const [own = format] = next.content.flatMap((node) =>
    node.kind === 'text' ? [node.format] : [],
  );
  if (before && (next.marker || (inTable(next) && !inTable(before)))) {
    const going = endAtParagraphEnd(before, from, endsFirst ? {} : wanted, format);
    next.content.splice(0, markers, ...others, ...transition(going, wanted, own));
    return;
  }
  next.content.splice(0, markers, ...others, ...ended, ...transition(start, wanted, own));
}
