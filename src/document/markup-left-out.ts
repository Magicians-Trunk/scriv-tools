/**
 * What a document's markup asks for that the compile goes on without: a look that Markdown has no
 * mark for, and a link that the compile writes in another way than Scrivener.
 */
import type { LeftOutId } from '../compile/register/left-out-id.ts';
import { raisedOf } from '../rtf/raised-text.ts';
import { isDrawn } from '../rtf/rich-text.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/** The formatting of text that the conversion of rich text goes on without. */
export function unwrittenLook(format: CharacterFormat): LeftOutId[] {
  const { strike, underline } = format;
  return [
    ...(isDrawn(strike) ? ['text-to-markdown/strikethrough' as const] : []),
    ...(isDrawn(underline) ? ['text-to-markdown/underline' as const] : []),
    ...(raisedOf(format) ? ['text-to-markdown/superscript-subscript' as const] : []),
  ];
}
