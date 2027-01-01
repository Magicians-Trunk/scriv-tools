/**
 * The files copied out of another project as a project's folder holds them, and how the library
 * writes the copied snapshots' own files for the copies: their index names the styles, and
 * Scrivener's search index of them names the item.
 */
import * as path from 'pathe';
import type { CopiedItems } from './copy-items.ts';
import { textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { snapshotIndexesFile, snapshotsFile } from './snapshots.ts';
import type { Snapshot } from './snapshots.ts';
import { refuseUnknown } from './unsupported.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';

/** Where the library reads the copied files, as a project's folder: nothing outside the copy. */
export const COPIED_DIR = '/copied.scriv';

/** The copied files, as a project's folder at `COPIED_DIR` holds them. */
export const copiedFiles = (copied: CopiedItems) =>
  memoryFiles(copied.files.map(([file, bytes]) => [path.join(COPIED_DIR, file), bytes]));

/** A snapshot file's name inside its item's snapshots, `Snapshots/<ID>.snapshots/<name>`. */
const SNAPSHOT_FILE = /^Snapshots\/[^/]+\.snapshots\/([^/]+)$/u;

/** How to write a copied snapshot file for a copy: from its bytes, the copy's ID and styles. */
export type Rewrite = (
  bytes: Uint8Array,
  id: string,
  styleOf: (id: string) => string,
) => Uint8Array;

/**
 * How to write each copied snapshot file that names its item or styles for the copy, by its
 * path inside the project: the index, whose StyleIDs number the snapshot's style markers, and
 * Scrivener's search index of the snapshots, which names the item by its ID.
 *
 * @throws {@link UnsupportedError} When one holds what the library does not know, which a write of
 *   it would drop.
 */
export async function snapshotRewrites(copied: CopiedItems): Promise<Map<string, Rewrite>> {
  const files = copiedFiles(copied);
  const rewrites = new Map<string, Rewrite>();
  for (const [file] of copied.files) {
    const name = SNAPSHOT_FILE.exec(file)?.[1];
    if (name === 'index.xml') {
      const { snapshots } = await readCopied(files, file, snapshotsFile);
      rewrites.set(file, (bytes, _id, styleOf) => restyledIndex(bytes, snapshots, styleOf));
    } else if (name === 'snapshot.indexes') {
      const searched = await readCopied(files, file, snapshotIndexesFile);
      rewrites.set(file, (_bytes, id) =>
        textBytes(writeXml(snapshotIndexesFile.write({ ...searched, binderId: id }))),
      );
    }
  }
  return rewrites;
}

/**
 * What a copied file holds, as its codec reads it.
 *
 * @throws {@link UnsupportedError} When it holds what the library does not know.
 */
async function readCopied<T>({ promises }: MemoryFiles, file: string, codec: Codec<T>): Promise<T> {
  const unread = newUnread();
  const root = await readXmlAsync(path.join(COPIED_DIR, file), codec.name, promises, { unread });
  const held = codec.read(root, unread);
  refuseUnknown(file, unread);
  return held;
}

/** A snapshot index's bytes, with this project's styles: as they were when that changes none. */
function restyledIndex(bytes: Uint8Array, held: Snapshot[], styleOf: (id: string) => string) {
  const restyled = held.map(({ styleIds, ...snapshot }): Snapshot =>
    styleIds === undefined
      ? snapshot
      : { ...snapshot, styleIds: styleIds.split(',').map(styleOf).join(',') },
  );
  if (restyled.every(({ styleIds }, at) => styleIds === held[at]!.styleIds)) {
    return bytes;
  }
  return textBytes(writeXml(snapshotsFile.write({ version: '1.0', snapshots: restyled })));
}
