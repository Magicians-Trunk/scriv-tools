/**
 * Where each element of an XML text is, so that a write can change one element and keep every
 * other byte as it was. This is a lexer over XML's own markup: tags, comments, CDATA and the
 * declarations, by the XML grammar.
 */

/** An element's place in an XML text, or a comment's or other markup's, which has no name. */
export interface XmlSpan {
  /** The element's name, or `''` for a comment, a CDATA section or other markup. */
  name: string;
  /** Where its open tag starts. */
  start: number;
  /** Where its open tag ends. */
  open: number;
  /** Where its close tag starts, or where its open tag ends when it has none. */
  close: number;
  /** Where it ends: after its close tag, or after its open tag when it has none. */
  end: number;
  /** What it holds, in order: elements, comments and other markup, but no text. */
  children: XmlSpan[];
}

/** What a tag holds up to its `>`: an attribute's quoted value can hold a `>` of its own. */
const IN_TAG = `(?:[^>"']|"[^"]*"|'[^']*')*`;

/** Comments, CDATA, declarations and processing instructions, then tags with each one's name. */
const MARKUP = new RegExp(
  `<!--[\\s\\S]*?-->|<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|<[?!]${IN_TAG}>|<(/?)([^\\s/>]+)${IN_TAG}>`,
  'g',
);

/** The end of a tag that closes itself, `/>`. */
const SELF_CLOSED = '/>';

/**
 * The elements of an XML text, where each is, and what each holds. The text must be well-formed,
 * as one is after a parser has read it.
 *
 * @param source - The XML text.
 * @returns What is at its top level: its root element, and any declaration or comment.
 */
export function xmlSpans(source: string): XmlSpan[] {
  const top: XmlSpan = { name: '', start: 0, open: 0, close: 0, end: source.length, children: [] };
  const open = [top];
  for (const found of source.matchAll(MARKUP)) {
    const [tag, closing, name] = found;
    const end = found.index + tag.length;
    const parent = open.at(-1)!;
    if (closing) {
      parent.close = found.index;
      parent.end = end;
      open.pop();
      continue;
    }
    const span = { name: name ?? '', start: found.index, open: end, close: end, end, children: [] };
    parent.children.push(span);
    if (name !== undefined && !tag.endsWith(SELF_CLOSED)) {
      open.push(span);
    }
  }
  return top.children;
}

/** The spaces and tabs that a span's line starts with, before it. */
export function lineIndent(source: string, { start }: Pick<XmlSpan, 'start'>): string {
  const line = source.slice(source.lastIndexOf('\n', start - 1) + 1, start);
  return /[ \t]*$/.exec(line)![0];
}

/**
 * Where a span's line starts, when only its indent comes before it on that line. Otherwise it is
 * where the span starts. A write that takes the span out takes out its line with it.
 */
export function lineStart(source: string, span: Pick<XmlSpan, 'start'>): number {
  const before = span.start - lineIndent(source, span).length;
  if (source[before - 1] !== '\n') {
    return span.start;
  }
  return source[before - 2] === '\r' ? before - 2 : before - 1;
}

/** The line break a text uses: `\r\n` when it has one, or else `\n`. */
export const lineBreakOf = (source: string): string => (source.includes('\r\n') ? '\r\n' : '\n');

/**
 * An element's open tag as the text writes it, without its `>` or `/>`, so that a write can
 * close it either way and keep its attributes.
 */
export function openTag(source: string, span: Pick<XmlSpan, 'start' | 'open' | 'close'>): string {
  const tag = source.slice(span.start, span.open);
  const selfClosed = span.close === span.open && tag.endsWith(SELF_CLOSED);
  return tag.slice(0, selfClosed ? -SELF_CLOSED.length : -1).trimEnd();
}
