/**
 * The styles of a compile format that a reader of its output cannot tell apart: two or more styles
 * whose output starts with the same text. Text that only overlaps is no clash, because a reader
 * takes the longer text first.
 */
import { CHARACTER } from './compile-format.ts';
import { lineMarker, NO_STYLE, styleEnds } from '../document/paragraph-styles.ts';
import { hasFenceLine } from '../markdown/fence-languages.ts';
import type { StyleFunctions } from '../document/paragraph-styles.ts';
import type { FormatDesign, StyleDesign } from './format-design.ts';

/** Two or more styles of a format whose output starts with the same text. */
export interface StyleClash {
  /** The text that the output of each style starts with. */
  opening: string;
  /** The names of the styles, in the order of the format. */
  styles: string[];
}

/** What of a style the text before and after its own comes from. */
export type StyleEnd = Pick<
  StyleDesign,
  'name' | 'type' | 'prefix' | 'suffix' | 'paraPrefix' | 'paraSuffix' | 'deleteText'
>;

/**
 * The text that the compile writes before text in a style. A paragraph style writes the line marker
 * of a block quote or a code block first, then its prefix, then its text for each line. A character
 * style writes its prefix, after the backtick of a code span, and no text for each line.
 *
 * @param style - The style of the format.
 * @param functions - The names of the styles that the format gives a Markdown meaning.
 * @returns The text before text in the style. A style whose text the compile leaves out writes
 *   none.
 */
export function styleOpening(style: StyleEnd, functions: StyleFunctions): string {
  if (style.deleteText) {
    return '';
  }
  const { open } = styleEnds(
    { name: style.name, style: { ...NO_STYLE, prefix: style.prefix } },
    functions,
  );
  if (style.type === CHARACTER) {
    return open;
  }
  return `${lineMarker(style.name, functions)}${style.prefix}${style.paraPrefix}`;
}

/**
 * The text that the compile writes after text in a style. A character style writes its suffix,
 * before the backtick of a code span. A paragraph style writes its text for each line, then its
 * suffix, once after the last paragraph of a run in the style. It writes no backtick.
 *
 * @param style - The style of the format.
 * @param functions - The names of the styles that the format gives a Markdown meaning.
 * @returns The text after text in the style. A style whose text the compile leaves out writes
 *   none.
 */
export function styleClosing(style: StyleEnd, functions: StyleFunctions): string {
  if (style.deleteText) {
    return '';
  }
  const { close } = styleEnds(
    { name: style.name, style: { ...NO_STYLE, suffix: style.suffix } },
    functions,
  );
  return style.type === CHARACTER ? close : `${style.paraSuffix ?? ''}${style.suffix}`;
}

/**
 * The names of the styles that the design gives a Markdown meaning, from their IDs. A code blocks
 * style with its code fence on a line of its own has none, as the compile turns that setting off
 * for it.
 */
export function styleFunctionsOf(design: FormatDesign): StyleFunctions {
  const named = (id: string) => design.styles.find((style) => style.id === id);
  const code = named(design.codeBlockStyle);
  return {
    blockQuoteStyle: named(design.blockQuoteStyle)?.name,
    codeBlockStyle: code && !hasFenceLine(code.prefix) ? code.name : undefined,
    codeSpanStyle: named(design.codeSpanStyle)?.name,
  };
}

/**
 * The styles of a format whose output starts with the same text, so that a reader of the output
 * cannot tell which style wrote it. A style with no text before its own leaves no mark to read,
 * and clashes with none.
 *
 * @param design - The design of the format, as `readFormatDesign` gives it.
 * @returns Each clash, in the order of its first style in the format.
 */
export function styleClashes(design: FormatDesign): StyleClash[] {
  const functions = styleFunctionsOf(design);
  const byOpening = new Map<string, string[]>();
  for (const style of design.styles) {
    const opening = styleOpening(style, functions);
    if (opening) {
      byOpening.set(opening, [...(byOpening.get(opening) ?? []), style.name]);
    }
  }
  return [...byOpening]
    .filter(([, styles]) => styles.length > 1)
    .map(([opening, styles]) => ({ opening, styles }));
}
