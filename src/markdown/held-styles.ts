/**
 * The styles of blocks that a list item holds. A project keeps such a block as a paragraph of its own
 * between two items, in a style that writes the indent of the item before each line: `Code Block ts
 * in List` beside `Code Block ts`, and `Code Block ts in List 2` for an item of an inner list.
 */
import { isFenceLineName } from './fence-words.ts';
import { lineMarker, NO_STYLE } from '../document/paragraph-styles.ts';
import type { StyleFunctions } from '../document/paragraph-styles.ts';
import type { CompileFormat, FormatStyle } from '../compile/compile-format.ts';

/** The name that the styles of a second paragraph in an item start with. */
const TEXT = 'Text';

/** What a style's name says after the name of the style that it is like. */
const HELD = /^(?<of>.+) in List(?: (?<level>[2-9]|[1-9]\d+))?$/;

/** A style of blocks in list items: the style that it is like, and how deep it stands. */
export interface HeldStyle {
  /** The style that it is like. None for plain text. */
  of: string | undefined;
  /** How many list items its text stands in. */
  level: number;
}

/** The name of the style of a block in a list item, by the style that it has outside a list. */
export const heldName = (of: string | undefined, level: number): string =>
  `${of ?? TEXT} in List${level > 1 ? ` ${level}` : ''}`;

/** What a style's name says of blocks in list items, if it is one of theirs. */
export function heldStyle(name: string | undefined): HeldStyle | undefined {
  const { of, level = '1' } = HELD.exec(name ?? '')?.groups ?? {};
  return of === undefined ? undefined : { of: of === TEXT ? undefined : of, level: Number(level) };
}

/** The style that a block in a list item has outside a list. Any other style is its own. */
export function styleOutside(name: string | undefined): string | undefined {
  const held = heldStyle(name);
  return held ? held.of : name;
}

/** Whether a style is that of plain text in a list item, such as `Text in List`. */
export function isHeldText(name: string | undefined): boolean {
  const held = heldStyle(name);
  return held !== undefined && held.of === undefined;
}

/** A fence that starts a line of what a style writes. */
const FENCE_LINE = /^(?:`{3,}|~{3,})/m;

/** The columns that a list goes in at each level, as Scrivener's compile writes it. */
export const LEVEL_COLUMNS = 4;

/** The spaces before each line of a block at a level. */
export const heldIndent = (level: number): string => ' '.repeat(LEVEL_COLUMNS * level);

/** Text with an indent before each line that has words. */
const indentLines = (text: string, indent: string): string => text.replaceAll(/^(?=.)/gm, indent);

/** What a style of the format writes around its text and before each paragraph. */
export type StyleTexts = Pick<FormatStyle, 'prefix' | 'suffix' | 'paraPrefix'>;

/**
 * Whether a style's text can have an indent before each line. Text before the first word, on its line,
 * would stand before the indent.
 */
const takesIndent = ({ prefix }: Pick<StyleTexts, 'prefix'>): boolean =>
  prefix === '' || prefix.endsWith('\n');

/** What a style writes, with an indent before each line. */
const indentedTexts = ({ prefix, suffix, paraPrefix }: StyleTexts, indent: string): StyleTexts => ({
  prefix: indentLines(prefix, indent),
  suffix: indentLines(suffix, indent),
  paraPrefix: `${indent}${paraPrefix}`,
});

/** What a style writes, with another indent in place of the one that it has for its level. */
export function reindented(style: FormatStyle, level: number, columns: number): FormatStyle {
  const from = heldIndent(level);
  const to = ' '.repeat(columns);
  const moved = (text: string) => text.replaceAll(/^ +/gm, (spaces) => spaces.replace(from, to));
  return {
    ...style,
    prefix: moved(style.prefix),
    suffix: moved(style.suffix),
    paraPrefix: moved(style.paraPrefix),
  };
}

/** The marks of a fence that end a prefix. */
const LAST_FENCE = /(?:`{3,}|~{3,})$/;

/** The marks of a fence that end a style's prefix, where the first line of its text is what the fence says. */
export const lastFence = (prefix: string): string | undefined => LAST_FENCE.exec(prefix)?.[0];

/** A prefix without those marks. */
const withoutFence = (prefix: string): string => prefix.replace(LAST_FENCE, '');

/** A format's styles, and those of them that MultiMarkdown gives a meaning. */
type HeldFormat = StyleFunctions & Pick<CompileFormat, 'styles'>;

/**
 * What a style of the format writes when a list item holds its text: its own text, with the mark that
 * the compile gives it on each line, after the indent of the item. None where text on the line of the
 * first word would stand before the indent, or where code whose first line is its fence's has no fence.
 */
export function heldTexts(
  name: string,
  style: StyleTexts,
  format: StyleFunctions,
  level: number,
): StyleTexts | undefined {
  if (isFenceLineName(name)) {
    // The first line's own style writes the marks of the fence, after the indent.
    const prefix = withoutFence(style.prefix);
    return prefix === style.prefix
      ? undefined
      : indentedTexts({ ...style, prefix }, heldIndent(level));
  }
  // A fence takes no tab before it, since Markdown would read it as code.
  const mark = FENCE_LINE.test(style.prefix) ? '' : lineMarker(name, format);
  return takesIndent(style)
    ? indentedTexts({ ...style, paraPrefix: `${mark}${style.paraPrefix}` }, heldIndent(level))
    : undefined;
}

/**
 * The style of a format that a name means: the format's own, or for a block in a list item, else the
 * one that an ingest makes from the style that it is like. None where the format has neither.
 */
export function styleIn(format: HeldFormat, name: string | undefined): FormatStyle | undefined {
  const own = name === undefined ? undefined : format.styles.get(name);
  const held = heldStyle(name);
  if (own !== undefined || held === undefined) {
    return own;
  }
  const { of, level } = held;
  const like = of === undefined ? NO_STYLE : format.styles.get(of);
  const texts = like && heldTexts(of ?? '', like, format, level);
  const isCode = of !== undefined && of === format.codeBlockStyle;
  return texts && { ...like, ...texts, rawMarkup: like.rawMarkup || isCode };
}
