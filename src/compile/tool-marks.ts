/**
 * What a tool after Write changed in how a file is written, and not in what it says: the marks of a
 * list, the marks of emphasis, the spaces that pad a table, and where a line wraps.
 */
import type { List, ListItem, Nodes } from 'mdast';
import type { WordHunk } from '../compare/align.ts';
import { parsedTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { StylesBack } from './styles-back.ts';
import { placeIn, touch } from './word-merge.ts';

/** What stands before a list item's text: its indent, its mark, and the spaces after it. */
const LIST_MARK = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]*/;
const DIGITS = /\d+/;

/** What a mark's number reads as, to compare the marks of two items. */
const NUMBER = '#';

/** The list items of a Markdown tree, in reading order. */
const itemsOf = (node: Nodes): ListItem[] =>
  'children' in node
    ? node.children.flatMap((child: List['children'][number] | Nodes) =>
        child.type === 'listItem' ? [child, ...itemsOf(child)] : itemsOf(child),
      )
    : [];

/** Where the mark of each list item is in a text, from the start of its line where it can be. */
function markPlaces(text: string, { asTyped }: StylesBack): BlockPlace[] {
  return itemsOf(parsedTree(text, asTyped)).map(({ position }) => {
    const at = position!.start.offset!;
    const line = text.lastIndexOf('\n', at - 1) + 1;
    const start = text.slice(line, at).trim() === '' ? line : at;
    return { start, end: start + LIST_MARK.exec(text.slice(start))![0].length };
  });
}

const markOf = (text: string, { start, end }: BlockPlace) =>
  text.slice(start, end).replace(DIGITS, NUMBER);

/** A tool's mark with Write's, where Write has one other mark for it, of the same kind of list. */
const onlyMark = (mark: string, [only, ...others]: readonly string[]): [string, string][] =>
  others.length > 0 || only === mark || only!.includes(NUMBER) !== mark.includes(NUMBER)
    ? []
    : [[mark, only!]];

/**
 * The mark that Write gives a list item for each mark that the tools wrote, where they changed it
 * the same way everywhere.
 */
export function writtenMarks(
  piped: string,
  written: string,
  tool: readonly WordHunk[],
  styles: StylesBack,
): Map<string, string> {
  const found = new Map<string, Set<string>>();
  for (const place of markPlaces(piped, styles)) {
    const near = tool.filter((hunk) => touch(hunk, place));
    if (near.some(({ start, end }) => start < place.start || place.end < end)) {
      continue;
    }
    const mark = markOf(piped, place);
    const was = markOf(written, placeIn(place, tool, near));
    found.set(mark, (found.get(mark) ?? new Set()).add(was));
  }
  return new Map([...found].flatMap(([mark, was]) => onlyMark(mark, [...was])));
}

/** A text with each mark of `marks` as Write gives it. */
export function withMarks(
  text: string,
  marks: ReadonlyMap<string, string>,
  styles: StylesBack,
): string {
  let done = text;
  for (const place of marks.size === 0 ? [] : markPlaces(text, styles).toReversed()) {
    const was = marks.get(markOf(text, place));
    if (was !== undefined) {
      const [number = ''] = DIGITS.exec(text.slice(place.start, place.end)) ?? [];
      done = `${done.slice(0, place.start)}${was.replace(NUMBER, number)}${done.slice(place.end)}`;
    }
  }
  return done;
}

/** A part of a Markdown tree with no places, and with a line's wrap and its spaces as one space. */
function unplaced(key: string, value: Nodes): Nodes | undefined {
  if (key === 'position') {
    return undefined;
  }
  return value?.type === 'text' ? { ...value, value: value.value.replaceAll(/\s+/g, ' ') } : value;
}

/** What a stretch of Markdown says, where a line's wrap and its spaces say nothing. */
const saysOf = (markdown: string, { asTyped }: StylesBack) =>
  JSON.stringify(parsedTree(markdown, asTyped), unplaced);

/** Whether a text says the same with `put` in a stretch of it, by the blocks that the stretch is in. */
export function saysTheSame(
  text: string,
  blocks: readonly BlockPlace[],
  place: BlockPlace,
  put: string,
  styles: StylesBack,
): boolean {
  const over = blocks.filter((block) => touch(block, place));
  const start = Math.min(place.start, ...over.map((block) => block.start));
  const end = Math.max(place.end, ...over.map((block) => block.end));
  const changed = `${text.slice(start, place.start)}${put}${text.slice(place.end, end)}`;
  return saysOf(text.slice(start, end), styles) === saysOf(changed, styles);
}
