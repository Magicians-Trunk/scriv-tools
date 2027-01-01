/** The format's template for a linked comment. */
import { placeholderText } from '../compile/placeholder-syntax.ts';
import type { PlaceholderPart } from '../compile/placeholder-syntax.ts';

/** The auto-number stream of the comment template, as `<$n:comment>` names it by hand. */
const COMMENT_STREAM = 'comment';

/**
 * What one part of the comment template writes for one comment, or `undefined` for `<$lnk>`, the
 * linked text. `<$cmt>` is the comment. `<$n>` counts comments alone, once for each comment, so
 * the template can use it more than once for one ID. `<$date>` is today's date in short format.
 * Every other placeholder stays for the compile.
 *
 * @param part - A part of the template.
 * @param comment - The comment's ID, and its text.
 * @returns The text the part writes, with placeholders the compile fills, or `undefined` for the
 *   linked text.
 */
export function commentTemplateText(
  part: PlaceholderPart,
  comment: { id: string; text: string },
): string | undefined {
  if (part.kind === 'text') {
    return part.text;
  }
  if (part.slashes !== 0 || part.separator !== undefined) {
    return placeholderText(part);
  }
  if (part.name === 'lnk') {
    return undefined;
  }
  if (part.name === 'cmt') {
    return comment.text;
  }
  if (part.name === 'n') {
    const key = `${COMMENT_STREAM}:${comment.id}`;
    return placeholderText({ ...part, separator: ':', argument: [{ kind: 'text', text: key }] });
  }
  if (part.name === 'date') {
    return placeholderText({ ...part, name: 'shortdate' });
  }
  return placeholderText(part);
}
