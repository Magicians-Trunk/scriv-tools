/** The Markdown of a file as a tree, by the kind of file that it is in. */
import type { Root } from 'mdast';
import { isMdxFile } from './markdown-files.ts';
import { splitLists } from './split-lists.ts';
import type { LostWords } from './split-lists.ts';
import { parsedTree } from './markdown-tree.ts';

/**
 * The Markdown of a file as a tree, as `markdownTree` reads it. In an MDX file, each block of code is
 * HTML.
 *
 * @param file - The file's name or path.
 * @param markdown - The Markdown.
 * @param begun - The places where a line goes on.
 * @param lost - What a project can't hold of the words of list items, which then stand apart.
 */
export const fileTree = (
  file: string,
  markdown: string,
  begun: readonly number[] = [],
  lost?: LostWords,
): Root => splitLists(parsedFile(file, markdown, begun), lost);

/** The Markdown of a file as the parser reads it: each block that a list item holds is in its item. */
export const parsedFile = (file: string, markdown: string, begun: readonly number[] = []): Root =>
  parsedTree(markdown, false, begun, isMdxFile(file));
