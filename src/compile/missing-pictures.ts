/** The pictures of a new file that no file is there for. Their Markdown comes in as raw markup. */
import type { Nodes } from 'mdast';
import * as path from 'pathe';
import { fileTree } from '../markdown/file-tree.ts';
import { frontMatter } from '../markdown/front-matter.ts';
import { fileOf } from '../markdown/image-notes.ts';
import { readMarkdown } from '../markdown/markdown-files.ts';
import { isWebPicture } from '../markdown/web-pictures.ts';
import type { FileReads } from '../project/file-reads.ts';

/** The start of an address that names no file, such as `data:`. One letter alone is a drive. */
const SCHEME = /^[a-z][a-z\d+.-]+:/i;

/** What an address has after the path of its file. */
const PAST_PATH = /[?#].*$/;

/** The address of each picture under a node that names a file. */
const addressesIn = (node: Nodes): string[] =>
  node.type === 'image'
    ? isWebPicture(node) || SCHEME.test(node.url)
      ? []
      : [node.url]
    : 'children' in node
      ? node.children.flatMap(addressesIn)
      : [];

/**
 * What to say of each picture of a Markdown file whose own file can't be read, in the order of the file.
 * A path with a slash first can start at the output folder, as a site has it, or be a full path.
 *
 * @param reads - The file system that holds the file.
 * @param output - The output folder.
 * @param name - The file's path from there.
 */
export async function missingPictures(
  reads: FileReads,
  output: string,
  name: string,
): Promise<string[]> {
  const file = path.join(output, name);
  const text = await readMarkdown(reads, file);
  const addresses = new Set(addressesIn(fileTree(name, text.slice(frontMatter(text).end))));
  const missing: string[] = [];
  for (const address of addresses) {
    const at = fileOf(address.replace(PAST_PATH, ''));
    const places = path.isAbsolute(at)
      ? [path.join(output, at), at]
      : [path.join(path.dirname(file), at)];
    const found = await Promise.allSettled(places.map((place) => reads.stat(place)));
    if (found.every(({ status }) => status === 'rejected')) {
      missing.push(
        `${name}: No file can be read at "${address}", which a picture names. The Markdown of the picture comes in as it is. Put the file there, or change the address in the item.`,
      );
    }
  }
  return missing;
}
