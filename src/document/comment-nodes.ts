/** The comments that a compile keeps, each at the link that its text is. */
import { settingStop } from '../compile/register/setting-stop.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { commentTemplateText } from './comment-template.ts';
import { commentText } from './document.ts';
import type { DocumentText } from './document.ts';
import { isFootnoteMarker, linkedFootnote } from './linked-footnote.ts';
import type { MarkupInput, ResolvedNode } from './resolve-markup.ts';

/** A link to a comment, whose text the compile keeps, with the comment as the format writes it. */
export async function commentNodes(
  node: Extract<MarkupNode, { kind: 'link' }>,
  id: string,
  linkText: ResolvedNode[],
  comments: DocumentText['comments'],
  input: MarkupInput,
): Promise<ResolvedNode[]> {
  const { format, settings } = input;
  const linked = comments.find((comment) => comment.id === id);
  const { opens, closes } = input.noteParts?.get(node) ?? { opens: true, closes: true };
  if (linked?.footnote) {
    if (!closes) {
      return linkText;
    }
    const isMarker = await isFootnoteMarker(node.content, input);
    // A style that starts or ends at the mark still does.
    const kept = isMarker ? linkText.filter(({ kind }) => kind === 'style') : linkText;
    return [...kept, ...linkedFootnote(linked, settings.text)];
  }
  if (settings.text.removeComments) {
    return linkText;
  }
  if (format.htmlAnnotations && format.commentsAsAnnotations) {
    throw settingStop(
      'footnotes-comments/html-annotations',
      'a comment that the compile keeps, with Use format for comments off',
      'Turn on Use format for comments in the format, or set `removeComments` to true with `scriv-tools project choices --set`',
    );
  }
  const comment = { id, text: linked ? commentText(linked) : '' };
  let isAfter = false;
  return format.commentFormat.flatMap((part): ResolvedNode[] => {
    const value = commentTemplateText(part, comment);
    if (value === undefined) {
      isAfter = true;
      return linkText;
    }
    const written: ResolvedNode[] = [{ kind: 'text', text: value, written: true }];
    const isComment = part.kind !== 'text' && part.name === 'cmt';
    return (isAfter ? closes : opens)
      ? [
          {
            kind: 'remark',
            content: isComment ? [{ kind: 'remark', content: written, words: 'comment' }] : written,
            setting: 'footnotes-comments/comment-format',
          },
        ]
      : [];
  });
}
