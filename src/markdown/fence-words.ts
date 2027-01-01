/**
 * Code blocks whose fence says more than a language, such as `js [vite.config.js]`. A project keeps
 * such a block in one paragraph style, whose first line is what the fence says. The compile format
 * writes the fence right before that line, with no line break. The line has a character style too, so
 * that it reads apart from the code, and so that a block that lost its first line shows.
 */
import type { Code } from 'mdast';
import { heldStyle } from './held-styles.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** What the name of a code block's style ends with where the first line is what its fence says. */
const FENCE_LINE_ENDING = ' with Fence Line';

/** The character style of the first line of such a block. */
export const FENCE_LINE = 'Fence Line';

/**
 * The character style of that line in a list item, which the format gives the marks of the fence. The
 * indent of the item stands before the first word of a line, so the paragraph style can't write them.
 */
export const LIST_FENCE_LINE = 'List Fence Line';

/** Whether a character style is that of what a code block's fence says. */
export const isFenceLine = (style: string | undefined): boolean =>
  style === FENCE_LINE || style === LIST_FENCE_LINE;

/** The paragraph style of code whose first line is what its fence says. */
export const fenceLineStyle = (roles: Pick<StyleRoles, 'code'>): string =>
  `${roles.code}${FENCE_LINE_ENDING}`;

/** Whether a style's name is that of code whose first line is what its fence says. */
export const isFenceLineName = (style: string): boolean =>
  (heldStyle(style)?.of ?? style).endsWith(FENCE_LINE_ENDING);

/** Whether a style's name is that of such code in a list item. */
export const isListFenceName = (style: string): boolean =>
  heldStyle(style) !== undefined && isFenceLineName(style);

/** The character style of the first line of code in a style. */
export const fenceLineIn = (style: string): string =>
  isListFenceName(style) ? LIST_FENCE_LINE : FENCE_LINE;

/** What a code block's fence says after its marks: the language, and the words after it. */
export const fenceWords = ({ lang, meta }: Pick<Code, 'lang' | 'meta'>): string =>
  [lang, meta?.trimEnd()].filter(Boolean).join(' ');

/** The first word of a line, and the words after it, with no white space around either. */
const SAID = /^\s*(\S*)\s*(.*?)\s*$/;

/** What a fence says, as the language and the words after it. The white space around it says nothing. */
export function fenceSaid(words: string): Pick<Code, 'lang' | 'meta'> {
  const [, lang, meta] = SAID.exec(words)!;
  return { lang: lang!, ...(meta === '' ? {} : { meta: meta! }) };
}

/** The marks of a fence at the start of a code block, and the rest of the line. */
const OPENING_LINE = /^(?:`{3,}|~{3,})(.*)/;

/**
 * Whether the compile writes back the words that a code block's fence says. It writes one space after
 * the language, no escape and no character reference, and no words with a backtick can follow its
 * fence.
 */
export function keepsFenceWords(code: Code, source: string): boolean {
  const words = fenceWords(code);
  return !words.includes('`') && OPENING_LINE.exec(source)?.[1]?.trim() === words;
}

/** What a code block is: one in a language, or in none, or one whose fence says more. */
export function codeShape(
  { lang, meta }: Pick<Code, 'lang' | 'meta'>,
  isLanguage: (language: string) => boolean,
): Extract<BlockShape, { kind: 'code' }> {
  if (meta?.trim() || !isLanguage(lang ?? '')) {
    return { kind: 'code', fenceLine: true };
  }
  return { kind: 'code', ...(lang ? { language: lang } : {}) };
}
