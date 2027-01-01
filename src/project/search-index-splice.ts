/**
 * The search index's text with some entries written over it. Only those entries change, and only
 * in the text elements whose value changed. Every other byte stays as Scrivener wrote it: the
 * other entries, and in a changed entry its attributes, its other elements, its comments, its
 * CDATA and any text between its elements.
 */
import { escapedText, writeNode } from '../xml/xml-write.ts';
import type { XmlNode } from '../xml/xml-codec.ts';
import { lineBreakOf, lineIndent, lineStart, openTag, xmlSpans } from '../xml/xml-spans.ts';
import type { XmlSpan } from '../xml/xml-spans.ts';
import type { SearchEntry } from './search-index.ts';

/** An entry's texts, in the order Scrivener writes them. */
const ENTRY_KEYS = ['title', 'synopsis', 'text', 'notes', 'comments'] as const;

/** One of an entry's texts. */
type EntryText = (typeof ENTRY_KEYS)[number];

/** The element of an entry that holds each of its texts. */
export const ENTRY_TEXTS: Record<EntryText, string> = {
  title: 'Title',
  synopsis: 'Synopsis',
  text: 'Text',
  notes: 'Notes',
  comments: 'Comments',
};

/** The index's root element, the list of entries in it, and an entry. */
const ROOT = 'SearchIndexes';
const LIST = 'Documents';
const ENTRY = 'Document';

/** One level of indent, as Scrivener writes the index. */
const INDENT = '    ';

/** How deep an entry is in the index: in its list, in the root. */
const ENTRY_DEPTH = 2;

/** A stretch of a text to write over: where it starts and ends, and what goes in its place. */
export interface Splice {
  from: number;
  to: number;
  text: string;
}

/**
 * A text with each splice made, in any order. The splices do not overlap.
 *
 * @param source - The text.
 * @param splices - Each stretch to write over.
 * @returns The text with each stretch written over.
 */
export function spliced(source: string, splices: Splice[]): string {
  return splices
    .toSorted((one, other) => other.from - one.from)
    .reduce((text, { from, to, text: put }) => text.slice(0, from) + put + text.slice(to), source);
}

/** The indent of what an element holds: its first child's, or one level past its own. */
function innerIndent(source: string, span: XmlSpan): string {
  const first = span.children[0];
  return first ? lineIndent(source, first) : `${lineIndent(source, span)}${INDENT}`;
}

/**
 * An element with the splices made inside it, the splices placed in the text the whole element is
 * in. Its open tag stays as written. One left holding only white space closes in its open tag,
 * and one closed in its open tag that gains something opens.
 */
function withInside(source: string, span: XmlSpan, splices: Splice[]): string {
  const inside = spliced(source.slice(0, span.close), splices).slice(span.open);
  const tag = openTag(source, span);
  if (inside.trim() === '') {
    return `${tag}/>`;
  }
  if (span.close === span.end) {
    return `${tag}>${inside}${lineBreakOf(source)}${lineIndent(source, span)}</${span.name}>`;
  }
  return `${tag}>${inside}${source.slice(span.close, span.end)}`;
}

/** The splices that write an entry's texts that changed, and take out the ones it no longer has. */
function textSplices(source: string, span: XmlSpan, was: SearchEntry, laid: SearchEntry) {
  const splices: Splice[] = [];
  const line = `${lineBreakOf(source)}${innerIndent(source, span)}`;
  // Where a new text goes: after the last text before it that the entry keeps.
  let after = span.open;
  for (const key of ENTRY_KEYS) {
    const name = ENTRY_TEXTS[key];
    const child = span.children.find((each) => each.name === name);
    const value = laid[key];
    if (child && value === undefined) {
      splices.push({ from: lineStart(source, child), to: child.end, text: '' });
      continue;
    }
    if (value === undefined) {
      continue;
    }
    const written = `<${name}>${escapedText(value)}</${name}>`;
    if (!child) {
      splices.push({ from: after, to: after, text: `${line}${written}` });
    } else if (value !== was[key]) {
      const text = `${openTag(source, child)}>${escapedText(value)}</${name}>`;
      splices.push({ from: child.start, to: child.end, text });
    }
    if (child) {
      after = child.end;
    }
  }
  return splices;
}

/** Elements written at a place inside an element, each on a line of its own, at a depth. */
function added(source: string, span: XmlSpan, at: number, nodes: XmlNode[], depth: number) {
  const text = nodes.map((node) => `${lineBreakOf(source)}${writeNode(node, depth)}`).join('');
  return {
    from: span.start,
    to: span.end,
    text: withInside(source, span, [{ from: at, to: at, text }]),
  };
}

/**
 * The search index's text with the entries given written over the ones it has, and the others
 * added after its last entry. Each entry laid over keeps all that its model does not read, and an
 * entry given as `undefined` goes.
 *
 * @param source - The index's text, as Scrivener wrote it.
 * @param held - Each entry the text holds now, in order, as its model reads it.
 * @param entries - The entries to lay over it, by binder ID.
 * @param write - How an entry the text does not have yet is written, as an element.
 * @returns The index's text with those entries in.
 */
export function spliceIndexEntries(
  source: string,
  held: SearchEntry[],
  entries: ReadonlyMap<string, SearchEntry | undefined>,
  write: (entry: SearchEntry) => XmlNode,
): string {
  const root = xmlSpans(source).find(({ name }) => name === ROOT)!;
  const list = root.children.find(({ name }) => name === LIST);
  const spans = list?.children.filter(({ name }) => name === ENTRY) ?? [];
  const splices: Splice[] = [];
  const fresh: XmlNode[] = [];
  for (const [id, laid] of entries) {
    const at = held.findIndex((each) => each.id === id);
    const span = spans[at];
    if (laid === undefined) {
      if (span) {
        splices.push({ from: lineStart(source, span), to: span.end, text: '' });
      }
    } else if (!span) {
      fresh.push(write(laid));
    } else {
      const text = withInside(source, span, textSplices(source, span, held[at]!, laid));
      splices.push({ from: span.start, to: span.end, text });
    }
  }
  if (fresh.length > 0) {
    const last = spans.at(-1);
    if (last) {
      const text = fresh
        .map((node) => `${lineBreakOf(source)}${writeNode(node, ENTRY_DEPTH)}`)
        .join('');
      splices.push({ from: last.end, to: last.end, text });
    } else if (list) {
      splices.push(added(source, list, list.open, fresh, ENTRY_DEPTH));
    } else {
      const node = { name: LIST, attributes: [], content: fresh };
      splices.push(added(source, root, root.open, [node], 1));
    }
  }
  return spliced(source, splices);
}
