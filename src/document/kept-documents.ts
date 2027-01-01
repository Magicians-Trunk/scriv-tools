/** A project's documents, each kept as read for as long as its files stay the same. */
import * as path from 'pathe';
import type { MemoryFiles } from '../project/memory-files.ts';
import { documentPaths, projectDocuments } from './document.ts';
import type { DocumentPart, DocumentText, ProjectDocuments } from './document.ts';

/** The stamp of each of a document's files: none for a file not there. */
type DocumentStamps = readonly (number | undefined)[];

/** A document as read, and the stamp of each of its files then. */
interface KeptDocument {
  readonly stamps: DocumentStamps;
  /** The document. None before its first read ends. */
  text?: DocumentText;
  /** The first read as a promise, while it runs. */
  reading?: Promise<DocumentText>;
}

/** Documents that each stay as read for as long as their files keep their stamps. */
export interface KeptDocuments extends ProjectDocuments {
  /**
   * The same documents over a copy of the files. The two share each document whose files have the
   * same stamps in both, whichever reads it first: a look at one through the copy asks these
   * documents for it, so what the copy reads is there for them too. Once a file differs, each keeps
   * a document of its own. A read that fails for one leaves the other to read for itself.
   *
   * @param files - The copy of the files, as `copy` gives it.
   * @returns The documents of the copy, for reading only, as these are.
   */
  over: (files: MemoryFiles) => KeptDocuments;
}

/** Looks up a document as kept, where its files have the stamps given. */
type KeptLookup = (
  id: string,
  part: DocumentPart,
  stamps: DocumentStamps,
) => KeptDocument | undefined;

const sameStamps = (one: DocumentStamps, other: DocumentStamps) =>
  one.every((stamp, at) => stamp === other[at]);

/**
 * The documents in a project's folder. It reads each once, and keeps it for as long as its files
 * keep their stamps, so a look at a document that did not change reads no file. Calls that need one
 * document at the same time share one read. What it gives is shared: an edit changes a document
 * where it stands, so an edit reads its own from `projectDocuments`.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - The project's files in memory, which it reads the documents from.
 * @returns The documents, as promises. It reads synopses each time, as `projectDocuments` reads
 *   them.
 */
export const keptDocuments = (dir: string, files: MemoryFiles): KeptDocuments =>
  keptBeside(dir, files, () => undefined);

/** Kept documents, which take each one that `beside` keeps of files with the same stamps. */
function keptBeside(dir: string, files: MemoryFiles, beside: KeptLookup): KeptDocuments {
  const reading = projectDocuments(dir, files);
  const kept = new Map<string, KeptDocument>();
  const stampsOf = (id: string, part: DocumentPart): DocumentStamps => {
    const now = files.stamps();
    return documentPaths(dir, id, part).map((file) => now.get(file));
  };
  const heldOf = (id: string, part: DocumentPart, stamps = stampsOf(id, part)): KeptDocument => {
    const place = path.join(id, part);
    const held = kept.get(place);
    if (held && sameStamps(held.stamps, stamps)) {
      return held;
    }
    const fresh = beside(id, part, stamps) ?? { stamps };
    kept.set(place, fresh);
    return fresh;
  };
  const lookup: KeptLookup = (id, part, stamps) =>
    sameStamps(stampsOf(id, part), stamps) ? heldOf(id, part, stamps) : undefined;
  /** Reads a document, and keeps it only if its files are still those that the read started on. */
  const firstRead = async (held: KeptDocument, id: string, part: DocumentPart) => {
    const document = await reading.promises.text(id, part);
    if (sameStamps(held.stamps, stampsOf(id, part))) {
      held.text = document;
    }
    return document;
  };
  const keptText = async (id: string, part: DocumentPart = 'content'): Promise<DocumentText> => {
    const held = heldOf(id, part);
    if (!held.text) {
      held.reading ??= firstRead(held, id, part).finally(() => (held.reading = undefined));
      await held.reading;
    }
    // A change to its files meanwhile left nothing kept, so it reads again what they hold now.
    return held.text ?? (await keptText(id, part));
  };
  return {
    promises: { text: keptText, synopsis: reading.promises.synopsis },
    over: (copy) => keptBeside(dir, copy, lookup),
  };
}
