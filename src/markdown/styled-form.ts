/** A form's paragraphs, with only the looks and the space that their styles do not give. */
import { paragraphLook } from '../edit/edit-pieces.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { ownLook } from '../edit/own-look.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { spaceAsRead } from '../edit/paragraph-spacing.ts';

/** The styles of the paragraphs that show some text in a look. */
const stylesIn = (paragraphs: readonly WrittenParagraph[], look: 'bold' | 'italic') =>
  new Set(paragraphs.filter(({ text }) => text.some((piece) => piece[look])).map((p) => p.style));

/**
 * A form's paragraphs as a read of them gives their text: a look that a paragraph's style gives, such
 * as bold in a bold heading style, is the style's own and no look of the text. A space that its style
 * gives is the style's own too. Where the item shows bold or italic text in a style that gives the look,
 * a character style writes it there, so the look is the text's own.
 *
 * @param project - The project's styles.
 * @param paragraphs - The paragraphs that the form holds now.
 * @param held - The paragraphs of the item before, as a form shows them.
 */
export function inTheirStyles(
  project: Styles,
  paragraphs: readonly WrittenParagraph[],
  held: readonly WrittenParagraph[],
) {
  const [bold, italic] = [stylesIn(held, 'bold'), stylesIn(held, 'italic')];
  return paragraphs.map((paragraph) => {
    const { style } = paragraph;
    const look = {
      ...paragraphLook(project, style),
      ...(bold.has(style) ? { bold: false } : {}),
      ...(italic.has(style) ? { italic: false } : {}),
    };
    return {
      ...paragraph,
      ...spaceAsRead(project, style, paragraph),
      text: paragraph.text.map((piece) => ownLook(piece, look)),
    };
  });
}
