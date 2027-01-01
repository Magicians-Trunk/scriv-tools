/** The looks of a piece of text that are its own, and not its paragraph's. */
import { isDrawn } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import type { Inline } from './edit-pieces.ts';
import { raisedOf } from '../rtf/raised-text.ts';

/**
 * A piece with only the looks that its paragraph's look does not give: bold text in a bold style
 * is the style's bold, and no look of its own.
 */
export function ownLook(
  { bold, italic, underline, strike, script, ...piece }: Inline,
  look: CharacterFormat,
): Inline {
  return {
    ...piece,
    ...(bold && !look.bold ? { bold } : {}),
    ...(italic && !look.italic ? { italic } : {}),
    ...(underline && !isDrawn(look.underline) ? { underline } : {}),
    ...(strike && !isDrawn(look.strike) ? { strike } : {}),
    ...(script && script !== raisedOf(look) ? { script } : {}),
  };
}
