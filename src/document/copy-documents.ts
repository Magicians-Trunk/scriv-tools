/** The documents of the copies of one project, each read again only where its bytes differ. */
import { bytesIfThere } from '../project/file-reads.ts';
import { sameBytes } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { documentOf, documentPaths, projectDocuments } from './document.ts';
import type { DocumentPart, DocumentText, ProjectDocuments } from './document.ts';

/** The bytes of each file that an item's text or notes come from, and none for a file not there. */
async function documentBytes(
  dir: string,
  files: MemoryFiles,
  id: string,
  part: DocumentPart,
): Promise<DocumentBytes> {
  const held: (Uint8Array | undefined)[] = [];
  for (const file of documentPaths(dir, id, part)) {
    held.push(await bytesIfThere(files.promises, file));
  }
  return held;
}

/** The bytes of each of a document's files: none for a file not there. */
type DocumentBytes = readonly (Uint8Array | undefined)[];

/** Whether each file of a document holds the same bytes as before, or is still not there. */
const sameFiles = (one: DocumentBytes, other: DocumentBytes) =>
  one.every((bytes, at) => {
    const now = other[at];
    return sameBytes(bytes, now);
  });

/** The last read of each document of some copies of one project, by the path of its RTF. */
export type ReadDocuments = Map<string, { held: DocumentBytes; text: DocumentText }>;

/**
 * The documents of a copy of a project, for reading only. A document whose files hold the same bytes
 * as in the copy read before is the one that was read then.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - The files of the copy.
 * @param read - What the copies read, which each read adds to.
 * @returns The documents, as promises.
 */
export function copyDocuments(
  dir: string,
  files: MemoryFiles,
  read: ReadDocuments,
): ProjectDocuments {
  const { synopsis } = projectDocuments(dir, files).promises;
  return {
    promises: {
      async text(id, part = 'content') {
        const held = await documentBytes(dir, files, id, part);
        const [place] = documentPaths(dir, id, part);
        const last = read.get(place!);
        if (last !== undefined && sameFiles(last.held, held)) {
          return last.text;
        }
        const now = { held, text: documentOf(dir, id, part, held) };
        read.set(place!, now);
        return now.text;
      },
      synopsis,
    },
  };
}
