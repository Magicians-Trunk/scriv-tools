/**
 * The links between files in a folder where files moved. A compile writes each link to the file's
 * new path. A file on the disk can still hold the old address, which nobody changed. So the ingest
 * compares it with a compile that writes the address that the file holds.
 */
import type { Nodes } from 'mdast';
import * as path from 'pathe';
import { fileLinkPath } from '../compile/file-address.ts';
import type { FileMove } from '../git/file-likeness.ts';
import { isThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { readMarkdown } from './markdown-files.ts';
import { fileTree } from './file-tree.ts';

/** The files that each link under a node goes to, as written, without the heading in them. */
function linkedFiles(node: Nodes): string[] {
  const own = node.type === 'link' ? [node.url.split('#')[0]!] : [];
  return 'children' in node ? [...own, ...node.children.flatMap(linkedFiles)] : own;
}

/**
 * The model, whose compile writes the old address of a link where the file on the disk still holds
 * that address. Every other link takes the address that the compile gives it.
 *
 * @param model - The model, whose items have the new paths.
 * @param reads - The reads of the files on the disk.
 * @param root - The folder that the paths start from.
 * @param held - The files that the compile writes, by their paths from the folder.
 * @param moved - The files that moved. One whose old path the compile still writes counts for none.
 * @throws Error When the read of a file fails, as the files give it.
 */
export async function withHeldLinks(
  model: ScrivenerModel,
  reads: FileReads,
  root: string,
  held: ReadonlySet<string>,
  moved: readonly FileMove[],
): Promise<ScrivenerModel> {
  const was = new Map(
    moved
      .filter(({ from, to }) => held.has(to) && !held.has(from))
      .map(({ from, to }) => [to, from]),
  );
  if (was.size === 0) {
    return model;
  }
  const links = new Map<string, Set<string>>();
  for (const name of held) {
    const file = path.join(root, name);
    if (await isThere(reads, file)) {
      links.set(name, new Set(linkedFiles(fileTree(name, await readMarkdown(reads, file)))));
    }
  }
  const before = (name: string) => was.get(name) ?? name;
  return {
    ...model,
    heldAddress: (from, to) => {
      const address = fileLinkPath(before(from), before(to));
      return links.get(from)?.has(address) ? address : undefined;
    },
  };
}
