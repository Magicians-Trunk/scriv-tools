/**
 * The lines of raw markup as paragraphs of a project. Scrivener writes each line as a paragraph, and
 * an empty line as an empty one.
 */
import type { CompileWriting } from './compile-writing.ts';
import type { TextBlock } from './markdown-tree.ts';

/** The empty lines around a paragraph in a style that the format gives no space. */
const NO_LINES = { before: 0, after: 0 };

/** The space of a paragraph that has none of its own. */
const NO_SPACE = { spaceBefore: 0, spaceAfter: 0 };

/**
 * The text of each paragraph that raw markup is in a style. None where the style can't hold it.
 *
 * @param text - The raw markup.
 * @param style - Its style.
 * @param writing - How the compile writes text.
 */
export function rawLinesIn(
  text: string,
  style: string,
  { spacesStyle, spaceLines }: Pick<CompileWriting, 'spacesStyle' | 'spaceLines'>,
): string[] | undefined {
  const { before, after } = spacesStyle(style) ? spaceLines(style, NO_SPACE) : NO_LINES;
  const lines = text.split('\n'.repeat(before + after + 1));
  const isHeld = before + after === 0 || lines.every((line) => line !== '' && !line.includes('\n'));
  return isHeld ? lines : undefined;
}

/** Why raw markup can't come in to a style that the compile writes with empty lines around it. */
export const noLines = (style: string): string =>
  `The compile format puts space around each paragraph of the style "${style}", so the compile would write an empty line between two lines of this raw markup. To keep the lines together, set the space of the style to 0 in the format, or give the format another raw markup style with no space.`;

/**
 * Raw markup as paragraphs: one for each line, and an empty one for each empty line, as Scrivener
 * writes it. In a style that the compile writes with empty lines around each paragraph, a paragraph
 * ends only where the text has as many.
 *
 * @param text - The raw markup.
 * @param style - Its style.
 * @param writing - How the compile writes text.
 * @returns The paragraphs. None where such a style can't hold the text, as `noLines` says.
 */
export function rawParagraphs(
  text: string,
  style: string,
  writing: CompileWriting,
): TextBlock[] | undefined {
  const lines = rawLinesIn(text, style, writing);
  return lines?.map((value) => ({
    kind: 'text',
    shape: { kind: 'paragraph' },
    atoms: value === '' ? [] : [{ value }],
    style,
    raw: true,
    ...(value === '' && { isEmptyLine: true }),
  }));
}

/** The lines of raw markup, each some columns further in, or less far where the count is below 0. */
export const movedLines = (text: string, columns: number): string =>
  columns >= 0
    ? text.replaceAll(/^(?=.)/gm, ' '.repeat(columns))
    : text.replaceAll(new RegExp(`^ {0,${-columns}}`, 'gm'), '');

/** How many spaces and tabs stand before a block of a file on its line, by where the block starts. */
export const indentBefore = (body: string, start: number): number =>
  start - (body.lastIndexOf('\n', start - 1) + 1);
