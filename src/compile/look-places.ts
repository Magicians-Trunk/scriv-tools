/**
 * Where a CommonMark reader reads the marks of bold and italics on a line of compiled text, and where
 * it shows code or HTML, in which it would show the marks.
 */
import type { Blockquote, List, ListItem, Nodes, Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { ends } from './output.ts';

/** A stretch of a line or a text, by its offsets. */
export interface Stretch {
  /** The offset of its first character. */
  start: number;
  /** The offset after its last character. */
  end: number;
}

/** A stretch of a line with marks around it. */
export interface MarkedStretch extends Stretch {
  marker: string;
}

/** The looks of one line in one pair of marks. */
export interface LineLooks extends MarkedStretch {
  /** The stretches inside it that have more marks, with those marks. */
  inner: MarkedStretch[];
  /** What a style writes before its text there. */
  opens: Stretch[];
  /** What a style writes after its text there. */
  closes: Stretch[];
  /** The text itself there. */
  texts: Stretch[];
}

/** A text with nothing in it that Markdown reads as a mark, between letters or digits. */
const PLAIN = /^[\p{L}\p{N}](?:[^*_`\\<[\]!]*[\p{L}\p{N}])?$/u;

/** A number that can start a list, which a mark of a list or a quote can stand before. */
const NUMBER_MARK = /^\d+[.)]\s/;

/** Text in one pair of brackets or quotation marks, as a style's prefix and suffix write them. */
const IN_A_PAIR = /^(?:\[(.*)\]|\((.*)\)|\{(.*)\}|"(.*)"|“(.*)”)$/u;

/** The characters that can start or end a link, code, HTML or an escape. */
const ACTIVE = /[`\\<[\]!]/;

/**
 * Whether marks around text with a space on each side read as bold or italics, with no reader to
 * say so. It is so for plain text, and for plain text in one pair where the rest of the line starts
 * no link, code or HTML that could take the pair in.
 */
function readsBetweenSpaces(core: string, rest: string): boolean {
  if (PLAIN.test(core)) {
    return !NUMBER_MARK.test(core);
  }
  const inner = IN_A_PAIR.exec(core)
    ?.slice(1)
    .find((text) => text !== undefined);
  return inner !== undefined && PLAIN.test(inner) && !ACTIVE.test(rest);
}

/** What a reader shows of Markdown: its text, code and HTML, and where its links and images go. */
function shown(node: Nodes): string {
  const own = 'value' in node ? node.value : '';
  const url = 'url' in node ? node.url : '';
  const inner = 'children' in node ? node.children.map((child) => shown(child)).join('') : '';
  return `${own}${url}${inner}`;
}

/**
 * Whether a node of `type` covers the range from `start` to `end`, its marks and all, or all but
 * the outer mark of `***`.
 */
function holds(node: Nodes, type: string, start: number, end: number): boolean {
  const from = node.position!.start.offset!;
  const to = node.position!.end.offset!;
  if (node.type === type && from - start === end - to && from - start <= 1 && from >= start) {
    return true;
  }
  return 'children' in node && node.children.some((child) => holds(child, type, start, end));
}

/**
 * Where the text of a line starts and ends as a reader sees it: after a heading's hashes, a list
 * marker or a quote's `>`, and before closing hashes. None where the line holds no text, as a code
 * block, a rule or HTML does not.
 */
function textBounds(
  tree: Root | List | ListItem | Blockquote,
): { start: number; end: number } | undefined {
  const first = tree.children[0];
  if (first === undefined) {
    return undefined;
  }
  if (first.type === 'paragraph' || first.type === 'heading') {
    const { children } = first;
    const last = children.at(-1);
    return last && { start: children[0]!.position!.start.offset!, end: last.position!.end.offset! };
  }
  return first.type === 'list' || first.type === 'listItem' || first.type === 'blockquote'
    ? textBounds(first)
    : undefined;
}

/** Each node of a type in a tree. */
function nodesOf(node: Nodes, type: Nodes['type']): Nodes[] {
  const inside = 'children' in node ? node.children.flatMap((child) => nodesOf(child, type)) : [];
  return node.type === type ? [node, ...inside] : inside;
}

const stretchOf = ({ position }: Nodes): Stretch => ({
  start: position!.start.offset!,
  end: position!.end.offset!,
});

const isIn = (inner: Stretch, outer: Stretch) =>
  inner.start >= outer.start && inner.end <= outer.end;

/** The stretch without the spaces at its ends. */
function trimmed(line: string, { start, end }: Stretch): Stretch {
  const { lead, core } = ends(line.slice(start, end));
  return { start: start + lead.length, end: start + lead.length + core.length };
}

/**
 * The marks of a look that what the styles write around the text does not write itself, as a prefix
 * and a suffix of `**` write bold.
 */
function lacking(tree: Root, line: string, { marker, opens, closes, texts }: LineLooks): string {
  const written = (type: 'strong' | 'emphasis') =>
    nodesOf(tree, type).some((node) => {
      const at = stretchOf(node);
      return (
        opens.some((open) => at.start >= open.start && at.start < open.end) &&
        closes.some((close) => at.end > close.start && at.end <= close.end) &&
        texts.every((text) => isIn(trimmed(line, text), at))
      );
    });
  const bold = marker.startsWith('**') && !written('strong') ? '**' : '';
  const italics = marker.length % 2 === 1 && !written('emphasis') ? '*' : '';
  return bold + italics;
}

/**
 * The stretches that have marks. Where one inside the first covers the same text as it, the two are
 * one, in bold and italics.
 */
function distinct([outer, ...inner]: [MarkedStretch, ...MarkedStretch[]]): MarkedStretch[] {
  const same = inner.find(({ start, end }) => start === outer.start && end === outer.end);
  const all = same ? [{ ...outer, marker: '***' }] : [outer, ...inner];
  return all.filter(({ start, end, marker }) => marker !== '' && start < end);
}

/** A line with marks around stretches of it, and where each stretch lands with its marks. */
function withMarkers(line: string, stretches: readonly MarkedStretch[]) {
  let text = '';
  let last = 0;
  const landed = stretches.map((stretch) => ({ ...stretch }));
  for (const { at, marker, opens, index } of markersOf(stretches)) {
    text += line.slice(last, at);
    last = at;
    if (opens) {
      landed[index]!.start = text.length;
    }
    text += marker;
    if (!opens) {
      landed[index]!.end = text.length;
    }
  }
  return { text: text + line.slice(last), landed };
}

/** One of the marks around a stretch. */
export interface Marker {
  at: number;
  marker: string;
  opens: boolean;
  /** Which stretch it is around, by its place in the list. */
  index: number;
}

/**
 * The marks around stretches, in the order that the line holds them. The first stretch is around the
 * others.
 */
export function markersOf(stretches: readonly MarkedStretch[]): Marker[] {
  const opening = stretches.map(({ start, marker }, index) => ({
    at: start,
    marker,
    opens: true,
    index,
  }));
  const closing = stretches.map(({ end, marker }, index) => ({
    at: end,
    marker,
    opens: false,
    index,
  }));
  return [...closing.toReversed(), ...opening].toSorted((a, b) => a.at - b.at);
}

/**
 * The marks around the looks of a line, each with the stretch that it is around, where a reader
 * reads them all. None in the list where the line has nothing to mark. Nothing where a reader would
 * not read them, or where the line holds only what a style writes before or after its text.
 *
 * @param line - The line, with the marks written in it so far.
 * @param looks - The looks, by their places in the line.
 * @param isBlock - Whether the line is in a table, a fence or front matter that a person typed.
 */
export function placedLooks(
  line: string,
  looks: LineLooks,
  isBlock: boolean,
): MarkedStretch[] | undefined {
  const { marker, inner, texts } = looks;
  const first = line.length - line.trimStart().length;
  const outer = trimmed(line, looks);
  if (outer.start === outer.end) {
    return [];
  }
  const isText = texts.some((text) => line.slice(text.start, text.end).trim() !== '');
  const isSpaced =
    outer.start > first &&
    /^\s?$/.test(line[outer.start - 1]!) &&
    /^\s?$/.test(line[outer.end] ?? '');
  const rest = line.slice(0, outer.start) + line.slice(outer.end);
  const core = line.slice(outer.start, outer.end);
  if (isText && inner.length === 0 && isSpaced && readsBetweenSpaces(core, rest)) {
    return [{ ...outer, marker }];
  }
  if (isBlock && outer.start <= first) {
    return undefined;
  }
  const plain = fromMarkdown(line);
  const bounds = textBounds(plain);
  if (!bounds) {
    return undefined;
  }
  const within = (stretch: Stretch) => ({
    start: Math.max(stretch.start, bounds.start),
    end: Math.min(stretch.end, bounds.end),
  });
  const { start, end } = within(outer);
  if (start >= end) {
    return [];
  }
  if (!isText && (line.slice(bounds.start, start) + line.slice(end, bounds.end)).trim() === '') {
    return undefined;
  }
  const stretches = distinct([
    { start, end, marker: lacking(plain, line, looks) },
    ...inner.map((each) => ({ ...within(trimmed(line, each)), marker: each.marker })),
  ]);
  const { text, landed } = withMarkers(line, stretches);
  const marked = fromMarkdown(text);
  const reads =
    shown(marked) === shown(plain) &&
    landed.every(
      (each) =>
        (!each.marker.startsWith('**') || holds(marked, 'strong', each.start, each.end)) &&
        (each.marker.length % 2 === 0 || holds(marked, 'emphasis', each.start, each.end)),
    );
  return reads ? stretches : undefined;
}

/**
 * What no other line is part of: an escaped character, and code between backticks that starts and
 * ends on one line.
 */
const ON_ONE_LINE = /\\[^\n]|(?<!`)(`+)(?!`)[^`\n]+\1(?!`)/g;

/** A text that can hold code or HTML over more than one line, or a line of code by its indent. */
const CODE_OR_HTML = /[`<\t]|~~~| {4}/;

/**
 * The stretches of a text that a reader shows as they stand: its code blocks and HTML blocks, by
 * whole lines, and the code and the HTML that run over lines inside a paragraph.
 */
export function shownAsTyped(text: string): Stretch[] {
  if (!CODE_OR_HTML.test(text.replaceAll(ON_ONE_LINE, ''))) {
    return [];
  }
  const typedIn = (node: Nodes, isPhrasing: boolean): Stretch[] => {
    const at = stretchOf(node);
    if (node.type === 'code' || (node.type === 'html' && !isPhrasing)) {
      return [{ start: text.lastIndexOf('\n', at.start - 1) + 1, end: at.end }];
    }
    if (node.type === 'inlineCode' || node.type === 'html') {
      return text.slice(at.start, at.end).includes('\n') ? [at] : [];
    }
    const isText = isPhrasing || node.type === 'paragraph' || node.type === 'heading';
    return 'children' in node ? node.children.flatMap((child) => typedIn(child, isText)) : [];
  };
  return typedIn(fromMarkdown(text), false);
}
