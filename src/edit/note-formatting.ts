/** What a note in a paragraph holds beside its words. */
import type { DocumentText } from '../document/document.ts';
import { isSpan } from '../rtf/markup.ts';
import { same } from '../rtf/rich-text.ts';
import { isPiece } from './edit-pieces.ts';

/**
 * Whether a paragraph's piece, as `readParagraphs` lists it, is a footnote, annotation or
 * Preserve Formatting that holds more than words in the look it opens in: bold text, a link, a
 * style. Made again from its words alone, such a note would lose that.
 */
export function holdsFormatting(document: DocumentText, paragraph: number, piece: number) {
  const node = document.paragraphs[paragraph]!.content.filter(isPiece)[piece]!;
  return (
    isSpan(node) &&
    node.content.some((part) => part.kind !== 'text' || !same(part.format, node.open?.format))
  );
}
