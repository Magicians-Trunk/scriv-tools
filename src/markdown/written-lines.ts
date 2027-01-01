/** The lines of a file that the compile writes otherwise in a list, in a quote and at a soft wrap. */
import type { Blockquote, List, ListItem, RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { writtenColumns } from './held-losses.ts';
import { goesOn, heldPlace } from './split-lists.ts';
import { indentUnder, isEvenIndent, itemMark } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { MarkedPlace } from './character-runs.ts';
import type { ClassifiedConstruct, FileReading } from './classify-constructs.ts';
import type { ClassifiedSection } from './classify-folder.ts';
import { itemLines } from './list-gaps.ts';
import { softWraps } from './soft-wraps.ts';

/** What stands after the mark of a list item as the compile writes it: a space and the item's text. */
const AFTER_MARK = /^ (?=\S|$)/;

/** A line of a quote that has its mark. */
const QUOTED = /^ {0,3}>/;

/** A line of a quote with one space between its mark and its text. */
const SPACED_MARK = /^> \S/;

/** A line that starts with white space. */
const INDENTED = /^[ \t]/;

/** A file's lines, and the constructs of its blocks by where each starts in the body. */
export interface FormReading {
  read: FileReading;
  lines: string[];
  constructs: Map<number, ClassifiedConstruct>;
  /** The constructs of each top-level block. */
  held: Map<RootContent, ClassifiedConstruct[]>;
  /** The places in the body of text in styles that keep it as typed, with the text of those styles. */
  typed: readonly BlockPlace[];
  /** The runs of text in a character style that writes text around them. */
  runs: readonly MarkedPlace[];
}

/** The line of the body, from 1, that a place in the file is on. */
export function lineAt({ lineStarts, from }: FileReading, place: number): number {
  const next = lineStarts.findIndex((start) => start + from > place);
  return next === -1 ? lineStarts.length : next;
}

/** Whether an item of a list has the mark and the place that the compile writes. */
function hasOwnMark(
  lines: readonly string[],
  { position }: ListItem,
  mark: string,
  indent: number,
): boolean {
  const { line, column } = position!.start;
  const text = lines[line - 1]!.slice(column - 1);
  return column - 1 === indent && text.startsWith(mark) && AFTER_MARK.test(text.slice(mark.length));
}

/** The lines of a paragraph after its first that start with white space, which the compile cuts. */
const movedIn = (lines: readonly string[], { position }: ListItem['children'][number]): number[] =>
  lines
    .slice(position!.start.line, position!.end.line)
    .flatMap((line, at) => (INDENTED.test(line) ? [position!.start.line + 1 + at] : []));

/** Whether a paragraph of an item goes in as the compile writes each after the first. */
function isAsFarIn(
  lines: readonly string[],
  { position }: ListItem['children'][number],
  indent: string,
): boolean {
  const { line, column } = position!.start;
  return lines[line - 1]!.slice(0, column - 1) === indent;
}

/** The lines of a list whose mark or indent the compile writes otherwise, in the style that it writes. */
export const listLines = (
  lines: readonly string[],
  list: List,
  style: MarkdownStyle = {},
  indent = 0,
): number[] =>
  list.children.flatMap((item, at) => {
    const mark = itemMark(style, list.ordered ? list.start! + at : undefined);
    const inner = indent + indentUnder(style, mark);
    const more = isEvenIndent(style) ? '\t' : ' '.repeat(inner);
    // The compile starts each item on a line of its own.
    const isShared =
      item.children[0]?.type === 'list' &&
      item.children[0].position!.start.line === item.position!.start.line;
    return [
      ...(goesOn(item) || (hasOwnMark(lines, item, mark, indent) && !isShared)
        ? []
        : [item.position!.start.line]),
      ...item.children.flatMap((child, place) =>
        child.type === 'list'
          ? listLines(lines, child, style, inner)
          : [
              ...(place === 0 || isAsFarIn(lines, child, more) ? [] : [child.position!.start.line]),
              ...movedIn(lines, child),
            ],
      ),
    ];
  });

/** The lines after the marks alone in a quote that the compile leaves out, or the last such line. */
function goneMarks({ children, position }: Blockquote): number[] {
  const { start, end } = position!;
  return [
    ...children.flatMap((child, at) => {
      const { line } = child.position!.start;
      const least = at === 0 ? start.line : children[at - 1]!.position!.end.line + 2;
      return line > least ? [line] : [];
    }),
    ...(end.line > children.at(-1)!.position!.end.line ? [end.line] : []),
  ];
}

/**
 * The lines in a quote where a paragraph starts after the first of its text, the lines with no mark,
 * and those whose mark has other spaces: the ones that the compile writes a space after, and the ones
 * that it writes bare. The text after the marks that stand alone, which it leaves out, comes too: each
 * before the first text and after the last, and each beyond one between two.
 */
export function quoteLines({ read, lines, constructs }: FormReading, quote: Blockquote) {
  const starts: number[] = [];
  const unmarked: number[] = [];
  const spaces: number[] = [];
  const bare: number[] = [];
  for (const { position } of quote.children) {
    const { place, textFrom, textTo, more = [] } = constructs.get(position!.start.offset!)!;
    const own = { start: textFrom ?? place.start, end: textTo ?? place.end };
    starts.push(...more.map(({ start }) => lineAt(read, start)));
    for (const { start, end } of [own, ...more]) {
      const first = lineAt(read, start);
      if (!SPACED_MARK.test(lines[first - 1]!)) {
        spaces.push(first);
      }
      for (let line = first + 1; line <= lineAt(read, end); line += 1) {
        if (!QUOTED.test(lines[line - 1]!)) {
          unmarked.push(line);
        }
      }
    }
  }
  // The mark alone on a line between two paragraphs has a space after it too, which the conversion
  // of rich text leaves out.
  const { scripts, spaces: takesSpaces } = read.reading.writing;
  const isBare = scripts && !takesSpaces;
  const others = isBare ? bare : spaces;
  for (const { position } of quote.children.slice(1)) {
    const line = position!.start.line - 1;
    if (lines[line - 1] !== (isBare ? '>' : '> ')) {
      others.push(line);
    }
  }
  return { gone: goneMarks(quote), starts, unmarked, spaces, bare };
}

/** The lines under a node that an ingest joins to the line before. */
export const wrapLines = ({ read, constructs }: FormReading, node: RootContent): number[] =>
  softWraps(
    {
      body: read.body,
      from: read.from,
      constructAt: (start) => constructs.get(start - read.from),
      textAt: read.textAt,
      writing: read.reading.writing,
    },
    node,
  ).map(({ end }) => lineAt(read, end));

/** A line of spaces and tabs alone. */
const SPACES_ALONE = /^[ \t]+$/;

/** The empty lines of a file that hold spaces, outside a block that comes in as it stands. */
export function spacedLines({ lines, held }: FormReading, nodes: readonly RootContent[]): number[] {
  const kept = nodes.filter(
    (node) => node.type === 'code' || held.get(node)![0]?.style.by === 'raw',
  );
  return lines.flatMap((line, at) => {
    const number = at + 1;
    const isKept = kept.some(
      ({ position }) => position!.start.line <= number && number <= position!.end.line,
    );
    return SPACES_ALONE.test(line) && !isKept ? [number] : [];
  });
}

/** The first line of text in a file that starts with empty lines, which no paragraph holds. */
export const startGap = ({ body, from }: FileReading, nodes: readonly RootContent[]): number[] =>
  from === 0 && body.startsWith('\n') ? [nodes[0]?.position!.start.line ?? 1] : [];

/** The blocks that the compile sets apart from the text above them with an empty line. */
const SET_APART: ReadonlySet<RootContent['type']> = new Set(['list', 'table']);

/**
 * The line of a block right under front matter that the compile writes an empty line before. The first
 * section holds both, so that is a list or a table, and in rich text any block but raw markup. Where a
 * layout writes the title of that section, a separator goes between the two.
 */
export function gapUnderFront(
  { read: { body, from, reading }, held }: FormReading,
  nodes: readonly RootContent[],
  [first]: readonly ClassifiedSection[],
): number[] {
  const [node] = nodes;
  if (from === 0 || node === undefined || body.startsWith('\n')) {
    return [];
  }
  const { spaces, scripts } = reading.writing;
  const isRaw = held.get(node)![0]?.style.by === 'raw';
  const isParted = first!.title
    ? spaces || !reading.separators.some((text) => `\n${body}`.startsWith(text))
    : !isRaw && (scripts || SET_APART.has(node.type));
  return isParted ? [node.position!.start.line] : [];
}

/**
 * The lines of the top-level blocks with spaces before the block. A block comes in without them, but
 * for raw markup, which keeps them. The indent of a list, and of a block in it, is named with its
 * marks, and that of a paragraph with its lines.
 */
export function indents({ read, held }: FormReading, nodes: readonly RootContent[]): number[] {
  return nodes.flatMap((node) => {
    const { start } = node.position!;
    const isRaw = held.get(node)![0]?.style.by === 'raw';
    const isHeld = heldPlace(node) !== undefined;
    const isIndented = !isRaw && !isHeld && node.type !== 'list' && node.type !== 'paragraph';
    const before = read.body.slice(read.lineStarts[start.line - 1], start.offset);
    return isIndented && SPACES_ALONE.test(before) ? [start.line] : [];
  });
}

/** The lines of the items of a list, and of its inner lists, that more than one empty line stands before. */
export function wideGaps(list: List): number[] {
  const rows = itemLines(list);
  return rows.slice(1).flatMap(({ first }, at) => (first - rows[at]!.last > 2 ? [first] : []));
}

/** The lines of the blocks that a list item holds which the compile writes further in or out. */
export const heldIndents = ({ read, held }: FormReading, nodes: readonly RootContent[]): number[] =>
  nodes.flatMap((node) => {
    const place = heldPlace(node);
    const isRaw = held.get(node)![0]?.style.by === 'raw';
    const { line, column } = node.position!.start;
    const isOwn =
      place === undefined ||
      isRaw ||
      column - 1 === writtenColumns(place, read.reading.model.format.markdown);
    return isOwn ? [] : [line];
  });
