/** How Markdown alone reads the code that the read of an MDX text gives as HTML. */
import { holdsTag } from './look-losses.ts';
import { markdownTree } from './markdown-tree.ts';

/**
 * Whether HTML that the read of an MDX text gives is code. An element is code only where Markdown alone
 * reads no HTML in it, as with braces in its tag.
 */
export const isMdxCode = (html: string): boolean =>
  !/^\s*</.test(html) || !holdsTag(markdownTree(html));

/** Whether Markdown alone reads code as one line of words, so that its text stays as it is. */
export const isOneLineOfWords = (code: string): boolean =>
  !code.includes('\n') &&
  markdownTree(code).children.every(
    (node) => node.type === 'paragraph' && node.children.every(({ type }) => type === 'text'),
  );
