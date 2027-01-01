/** The text that a design gives a layout's prefix or suffix, as the format holds it. */
import { plainDocument } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { LayoutDesign } from './format-design.ts';
import { holdsMore, ownLook } from './own-blocks.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';

/** A plain text in the look of the text that a prefix or suffix held, and in its paragraphs' format. */
function inLookOf(
  { paragraphs }: DocumentText,
  held: DocumentText,
  look: CharacterFormat,
): DocumentText {
  const { format, end } = held.paragraphs[0]!;
  return {
    ...held,
    paragraphs: paragraphs.map((paragraph) => ({
      ...paragraph,
      format,
      end: { ...paragraph.end, format: end.format },
      content: paragraph.content.map((node) => ({ ...node, format: look })),
    })),
  };
}

/**
 * The document of a layout's prefix or suffix, in a design. Where the text stays, so does all that the
 * document holds. A new text takes the one look of the text before it.
 *
 * @throws {@link EditError} On a new text for one with lists, tables, links, pictures, styles or
 *   several looks, which a design does not hold.
 */
export function ownDocument(
  model: SectionLayoutModel,
  side: 'prefix' | 'suffix',
  design: LayoutDesign,
  was: LayoutDesign,
): DocumentText {
  const held = model[side]?.document;
  if (held && design[side] === was[side]) {
    return held;
  }
  if (held && holdsMore(held)) {
    throw new EditError(
      `The section ${side} of the layout "${model.name}" has a list, a table, a link, a picture, a style or several looks, which a new text would lose. Change it in Scrivener.`,
    );
  }
  const written = plainDocument(design[side]);
  const look = held && ownLook(held);
  return look ? inLookOf(written, held, look) : written;
}
