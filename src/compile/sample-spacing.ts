/** The paragraph spacing of the sample text that a layout or a style shows its formatting with. */
import type { DocumentText } from '../document/document.ts';
import type { ParagraphFormat } from '../rtf/rich-text.ts';
import { formatsIn } from './sample-look.ts';

/** A paragraph's space before and after it, in twips, and the size of its text. */
export interface ParagraphSpacing extends Pick<ParagraphFormat, 'spaceBefore' | 'spaceAfter'> {
  /** The size of its first text, in points, by which the space comes to empty lines. */
  size?: number;
}

/** The spacing of a paragraph, with the size of its first text. */
export function spacingOf({
  content,
  end,
  format,
}: DocumentText['paragraphs'][number]): ParagraphSpacing {
  const [first = end.format] = formatsIn(content);
  const { spaceBefore, spaceAfter } = format;
  return {
    ...(spaceBefore === undefined ? {} : { spaceBefore }),
    ...(spaceAfter === undefined ? {} : { spaceAfter }),
    ...(first.size === undefined ? {} : { size: first.size }),
  };
}

/** The spacing of a document's first paragraph, as RTF formatting samples hold one, or none. */
export function sampleSpacing({ paragraphs }: DocumentText): ParagraphSpacing | undefined {
  const [first] = paragraphs;
  return first && spacingOf(first);
}
