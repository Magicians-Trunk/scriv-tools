/** The size of a paragraph's text, by which its space comes to empty lines. */
import type { DocumentReads } from '../document/document.ts';
import { DEFAULT_SIZE } from '../document/paragraph-spacing.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { PlainLooks } from '../rtf/plain-look.ts';
import { sampleOf } from './edit-pieces.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';

/**
 * Gives the size of the first text of a paragraph in a style, or in none, in points. The character
 * style of that text gives it before a size of the paragraph's own.
 */
export type TextSizes = (
  style: string | undefined,
  paragraph?: Partial<Pick<WrittenParagraph, 'look' | 'text'>>,
) => number;

/** The size that a style gives its text. None for a style that keeps the size of the text. */
function sizeOfStyle(
  styles: readonly ProjectStyle[],
  named: string | undefined,
): number | undefined {
  const style = styles.find(({ name }) => name === named);
  return style?.fontChange?.split('+').includes('Size')
    ? sampleOf(style).character.size
    : undefined;
}

/**
 * The sizes of the text of a project's paragraphs.
 *
 * @param styles - The project's styles.
 * @param plain - The size of its plain text, in points.
 */
export const textSizes =
  (styles: readonly ProjectStyle[], plain = DEFAULT_SIZE): TextSizes =>
  (style, paragraph) =>
    sizeOfStyle(styles, paragraph?.text?.[0]?.style) ??
    paragraph?.look?.size ??
    sizeOfStyle(styles, style) ??
    plain;

/**
 * The sizes of the text of an item's paragraphs.
 *
 * @param project - The project, for its styles and its plain text.
 * @param documents - Its documents, as promises.
 * @param item - The item's ID.
 */
export async function sizesOf(
  project: Pick<Project, 'binder' | 'dir' | 'files' | 'styles'>,
  documents: Pick<DocumentReads, 'text'>,
  item: string,
): Promise<TextSizes> {
  const look = await new PlainLooks(project, documents).of(item);
  return textSizes(project.styles, look?.character.size);
}
