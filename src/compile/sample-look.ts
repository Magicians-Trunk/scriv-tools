/** The bold and italics of the sample text that a layout or a style shows its formatting with. */
import type { GivenLook } from '../document/direct-look.ts';
import type { DocumentText } from '../document/document.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/**
 * The format of each piece of text, the text of links and notes too.
 *
 * @yields Each format, in the order of the text.
 */
export function* formatsIn(nodes: readonly MarkupNode[]): Generator<CharacterFormat> {
  for (const node of nodes) {
    if (node.kind === 'placeholder' || (node.kind === 'text' && node.text.trim() !== '')) {
      yield node.format;
    }
    if ('content' in node) {
      yield* formatsIn(node.content);
    }
  }
}

/** The bold and italics of a sample, which its first text shows. None for neither. */
export function sampleLook({ paragraphs }: DocumentText): GivenLook | undefined {
  const [format] = paragraphs.flatMap(({ content }) => [...formatsIn(content)]);
  if (!format?.bold && !format?.italic) {
    return undefined;
  }
  return {
    ...(format.bold ? { bold: true as const } : {}),
    ...(format.italic ? { italic: true as const } : {}),
  };
}
