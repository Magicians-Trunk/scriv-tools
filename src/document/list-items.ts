/**
 * A list item's marker, as the compile writes it: a bullet or a number with list conversion, or the
 * marker as the RTF draws it without.
 */
import type { RtfListItem } from './grouping.ts';
import { indentUnder, itemMark } from './markdown-style.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import { markup, without } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { NO_WAY_PAST, UnsupportedError } from '../project/unsupported.ts';

/** The list table's bullet format (`\levelnfc23`). Every other format numbers. */
const BULLET_FORMAT = 23;

/** The format for a level with no marker (`\levelnfc255`). */
const NO_MARKER_FORMAT = 255;

/** How the items of a list have counted at one of its levels. */
export interface ListCount {
  numbered: boolean;
  count: number;
  /** The list of the last item at the level. */
  override?: number | undefined;
}

/** The number of an item at its level, after those that counted there. */
function numberOf(
  { level, startAt = 1, override }: RtfListItem,
  numbered: boolean,
  listLevels: readonly ListCount[],
  { listNumbers }: MarkdownStyle,
): number {
  const current = listLevels[level];
  const goesOn = current?.numbered === numbered;
  if (listNumbers !== 'own') {
    return goesOn ? current.count + 1 : 1;
  }
  return goesOn && current.override === override ? current.count + 1 : startAt;
}

/** How many spaces the text goes in that stands under the last item of each of some levels. */
export const columnsUnder = (above: readonly ListCount[], style: MarkdownStyle): number =>
  above.reduce(
    (sum, { numbered, count }) =>
      sum + indentUnder(style, itemMark(style, numbered ? count : undefined)),
    0,
  );

/**
 * How deep the compile writes a list item. Scrivener 3.5.2 gives an item in a list style the levels of
 * the style alone, so an inner item in its Bullet List or Numbered List style stands in the outer list.
 * A Markdown style that names the indent of a level keeps each item at its own.
 *
 * @param level - The item's level in the document, from 0.
 * @param styleLists - The markers of the item's paragraph style, one for each level that it holds.
 */
export const writtenLevel = (
  level: number,
  styleLists: readonly string[] = [],
  { listIndent }: MarkdownStyle = {},
): number =>
  listIndent !== undefined || styleLists.length === 0
    ? level
    : Math.min(level, styleLists.length - 1);

/**
 * A list item's text, after its bullet or its number. Each level of `listLevels` counts through
 * the whole run of a list, across shallower items between. A run that starts on an inner item counts
 * that item once at each level above it. Where each list has its own number, a level counts anew under
 * each item, and only its own items count. The marks and the indent are those of `style`.
 */
export function listItemNodes(
  list: RtfListItem,
  run: BuiltParagraph,
  listLevels: ListCount[],
  style: MarkdownStyle = {},
): OutputNode[] {
  const { level, marker, override } = list;
  const numbered = isNumbered(list);
  const count = numberOf(list, numbered, listLevels, style);
  const above =
    style.listNumbers === 'own' ? { numbered: false, count: 0 } : { numbered, count: 1 };
  for (let depth = listLevels.length; depth < level; depth += 1) {
    listLevels[depth] = above;
  }
  listLevels[level] = { numbered, count, override };
  if (style.listNumbers === 'own') {
    listLevels.length = level + 1;
  }
  const indent = ' '.repeat(columnsUnder(listLevels.slice(0, level), style));
  // A heading style that starts on a list item: Scrivener writes the item's own marker as text
  // and drops the heading's prefix.
  const bullet = `${indent}${itemMark(style, numbered ? count : undefined)} `;
  return run.openedPrefix
    ? [markup(`${bullet}${marker}\t`), ...without(run.nodes, run.openedPrefix)]
    : [markup(bullet), ...run.nodes];
}

/**
 * A list item's marker without list conversion. Scrivener 3.5.2 writes the item as plain text,
 * after its marker as the RTF draws it: a tab, the marker and a tab. The RTF draws an item at each
 * level so.
 */
export const unconvertedMarker = ({ marker }: RtfListItem): OutputNode => markup(`\t${marker}\t`);

/** A marker that numbers: one with a digit, or a letter before its stop, such as `1.` or `b)`. */
const NUMBER_MARKER = /\p{N}|\p{L}[.)]/u;

/**
 * Whether a list item numbers: by its list level's format in the RTF's list table, or by its marker
 * as drawn, where the list table gives it a bullet.
 */
export function isNumbered({ format, counted, marker }: RtfListItem): boolean {
  if (format === undefined) {
    throw new UnsupportedError('a list item with no list definition', NO_WAY_PAST);
  }
  if (format === NO_MARKER_FORMAT) {
    throw new UnsupportedError('a list level with no marker', 'Give the list level a marker');
  }
  return counted === true || format !== BULLET_FORMAT || NUMBER_MARKER.test(marker);
}
