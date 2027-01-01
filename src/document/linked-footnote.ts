/** Linked footnotes: comments marked as footnotes, which words of the text link to. */
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { commentText } from './document.ts';
import type { Comment } from './document.ts';
import type { MarkupInput, ResolvedNode } from './resolve-markup.ts';

/** Paragraphs inside a footnote: a new line, indented to continue the note. */
export const FOOTNOTE_PARAGRAPH = '\n\t';

/**
 * A comment marked as a footnote, as Scrivener 3.5.2 compiles it: a footnote after the text that
 * links to it, whatever Remove comments says, or nothing when footnotes are removed. Its paragraphs
 * go on in one note, as those of an inline footnote do.
 */
export function linkedFootnote(
  comment: Comment,
  options: Pick<MarkupInput['settings']['text'], 'removeFootnotes'>,
): ResolvedNode[] {
  if (options.removeFootnotes) {
    return [];
  }
  return [
    {
      kind: 'footnote',
      content: [{ kind: 'text', text: commentText(comment, FOOTNOTE_PARAGRAPH) }],
      linked: true,
    },
  ];
}

/**
 * Whether the text that links to a footnote is the mark that the project gives to linked footnotes.
 * The compile takes it out of the text.
 */
export const isFootnoteMarker = async (
  content: MarkupNode[],
  { footnoteMarker }: Pick<MarkupInput, 'footnoteMarker'>,
): Promise<boolean> => markupText(content) === (await footnoteMarker?.());
