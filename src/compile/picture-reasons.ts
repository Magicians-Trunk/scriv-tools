/** Why a new picture in a compiled file can't map back to the project. */
import type { Nodes } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { isWebPicture } from '../markdown/web-pictures.ts';

/** The addresses of the pictures under a node, but for those on the web. */
function addressesIn(node: Nodes): string[] {
  if (node.type === 'image') {
    return isWebPicture(node) ? [] : [node.url];
  }
  return 'children' in node ? node.children.flatMap(addressesIn) : [];
}

/**
 * A reason for each picture that the file has and the compile does not write. The compile writes a
 * picture by the name of its file beside the output, never by the path that it came from.
 *
 * @param compiled - The text as the compile wrote it.
 * @param markdown - The text as the file has it now.
 */
export function pictureReasons(compiled: string, markdown: string) {
  const written = new Set(addressesIn(markdownTree(compiled)));
  const added = addressesIn(markdownTree(markdown)).filter((address) => !written.has(address));
  return [...new Set(added)].map((address) => ({
    reason: 'refused' as const,
    why: `The compile writes a picture by the name of its file, not by its path, so the picture "${address}" cannot come back from a compiled file. Put it in the item with item export and item import, then compile again.`,
  }));
}
