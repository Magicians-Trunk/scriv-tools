/**
 * The bold and italics that a style writes around its text and the text before and after it. They
 * are the style's, so the text that comes into a project has none of them.
 */
import type { Nodes } from 'mdast';
import { markdownTree } from './markdown-tree.ts';

/** Markdown's marks of bold, which the marks of bold and italics together hold too. */
const BOLD = '**';

/** Whether marks hold an odd number of asterisks, as those of italics do, alone or with bold. */
const isItalic = (marker: string) => marker.length % BOLD.length === 1;

/** A node without the bold or italics that a style's marks give the text in it. */
export function withoutLook<T extends Nodes>(node: T, marker: string): T {
  if (!('children' in node)) {
    return node;
  }
  const children = node.children.flatMap((child): Nodes[] => {
    const own: Nodes = withoutLook(child, marker);
    const isGiven =
      (own.type === 'strong' && marker.startsWith(BOLD)) ||
      (own.type === 'emphasis' && isItalic(marker));
    return isGiven ? own.children : [own];
  });
  return { ...node, children };
}

/** Whether all that nodes show is in the looks that are left to find. */
function isInLooks(node: Nodes, marker: string, bold: boolean, italic: boolean): boolean {
  const isBold = bold || node.type === 'strong';
  const isItalics = italic || node.type === 'emphasis';
  if ('children' in node) {
    return node.children.every((child) => isInLooks(child, marker, isBold, isItalics));
  }
  return (
    (node.type === 'text' && node.value.trim() === '') ||
    ((isBold || !marker.startsWith(BOLD)) && (isItalics || !isItalic(marker)))
  );
}

/**
 * Whether a reader has all of a text in the look of a style's marks, once they stand around it, as
 * the compile writes the text of the style.
 *
 * @param text - The text between the marks that the style writes before and after it.
 * @param marker - The marks.
 */
export const isAllInLook = (text: string, marker: string): boolean =>
  isInLooks(markdownTree(`${marker}${text}${marker}`), marker, false, false);
