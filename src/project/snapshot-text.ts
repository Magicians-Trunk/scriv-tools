/**
 * A snapshot's text as a search reads it and a replace writes it: its RTF, and its entry in
 * `snapshot.indexes`, the search index of the Snapshots Manager, each kept byte for byte where it
 * does not change.
 */
import * as path from 'pathe';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { openTag, xmlSpans } from '../xml/xml-spans.ts';
import { escapedText } from '../xml/xml-write.ts';
import { parseXml, wellFormed } from '../xml/xml.ts';
import { latin1Text, utf8Text } from './files.ts';
import { isThere } from './file-reads.ts';
import type { FileReads } from './file-reads.ts';
import { diskCalls } from './local-files.ts';
import { snapshotsFolder } from './item-folders.ts';
import { spliced } from './search-index-splice.ts';
import type { Project } from './project.ts';
import type { SavedFile } from './save-types.ts';
import { snapshotFile, snapshotIndexesFile, snapshotText } from './snapshots.ts';

/** A snapshot's entry in `snapshot.indexes`: what the model reads of it, and its text in the file. */
export interface SnapshotIndexEntry {
  /** The snapshot's text, as the Snapshots Manager's search reads it. */
  text?: string;
  /** The entry, every byte as the file holds it. */
  source: string;
}

/** A snapshot's entry in `snapshot.indexes`, and the element that holds its text. */
const ENTRY = 'Snapshot';
const ENTRY_TEXT = 'Text';

/** A file's text, as UTF-8. */
const utf8In = async (files: FileReads, file: string) => utf8Text(await files.readFile(file)).text;

/** The path of an item's `snapshot.indexes`. */
function indexesOf(dir: string, id: string) {
  return path.join(snapshotsFolder(dir, id), 'snapshot.indexes');
}

/**
 * Each entry of a `snapshot.indexes` text, what the model reads of it, and where it is. None when
 * the text does not read as the index: Scrivener makes it again.
 */
function indexEntries(source: string) {
  if (!wellFormed(source, snapshotIndexesFile.name)) {
    return [];
  }
  const root = parseXml(source, snapshotIndexesFile.name)!;
  const { snapshots } = snapshotIndexesFile.read(root, newUnread());
  const spans = xmlSpans(source)
    .find(({ name }) => name === snapshotIndexesFile.name)!
    .children.filter(({ name }) => name === ENTRY);
  return snapshots.map((entry, at) => ({ snapshot: entry, span: spans[at]! }));
}

/**
 * The entries of an item's `snapshot.indexes`, the search index of the Snapshots Manager, by each
 * snapshot's date. It is a small file of plain text, so a search reads it before a snapshot's RTF.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param files - The file system to read from.
 * @returns Each entry, by its snapshot's date. None when the item has no such file, or it does not
 *   read: Scrivener makes it again.
 */
export async function snapshotIndexEntries(
  dir: string,
  id: string,
  files: FileReads,
): Promise<Map<string, SnapshotIndexEntry>> {
  const file = indexesOf(dir, id);
  if (!(await isThere(files, file))) {
    return new Map();
  }
  const source = await utf8In(files, file);
  return new Map(
    indexEntries(source).map(({ snapshot: { date, text }, span }) => [
      date,
      { ...(text === undefined ? {} : { text }), source: source.slice(span.start, span.end) },
    ]),
  );
}

/**
 * A snapshot's entry in `snapshot.indexes` with new text, and every other byte as it was. Only an
 * entry whose text matched changes, so the entry has text.
 *
 * @param source - The entry, as the file holds it, with its text.
 * @param text - The snapshot's text, as Scrivener's index holds it.
 * @returns The entry, as the file is to hold it.
 */
export function withIndexedText(source: string, text: string): string {
  const entry = xmlSpans(source).find(({ name }) => name === ENTRY)!;
  const held = entry.children.find(({ name }) => name === ENTRY_TEXT)!;
  const written = `${openTag(source, held)}>${escapedText(text)}</${ENTRY_TEXT}>`;
  return spliced(source, [{ from: held.start, to: held.end, text: written }]);
}

/** A snapshot's text as a save writes it: its RTF, and its entry in `snapshot.indexes`. */
export interface SnapshotText {
  /** The snapshot, by its date. */
  date: string;
  /** Its RTF, as its file holds it. */
  rtf: string;
  /**
   * Its entry in `snapshot.indexes`, as the file holds it. None where the file has no entry for it,
   * which the save then leaves as it is.
   */
  indexed?: string;
}

/**
 * A snapshot's text as a save writes it back.
 *
 * @param date - The snapshot's date, as its index lists it.
 * @param rtf - Its RTF, as its file holds it.
 * @param indexed - Its entry in `snapshot.indexes`, as the file holds it. None where the file has
 *   no entry for it.
 * @returns The snapshot's text.
 */
export function snapshotHeld(date: string, rtf: string, indexed: string | undefined): SnapshotText {
  return { date, rtf, ...(indexed === undefined ? {} : { indexed }) };
}

/**
 * A snapshot's text as its files hold it now, which a save of it writes back byte for byte.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param date - The snapshot's date, as its index lists it.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The disk by default.
 * @returns Its RTF, and its entry in `snapshot.indexes` when that has one.
 * @throws Error When the date is not in the form Scrivener stamps, or the function cannot read the
 *   snapshot's RTF.
 */
export async function heldSnapshotText(
  dir: string,
  id: string,
  date: string,
  files: FileReads = diskCalls,
): Promise<SnapshotText> {
  const entries = await snapshotIndexEntries(dir, id, files);
  const rtf = await snapshotText(dir, id, { date }, files);
  return snapshotHeld(date, rtf, entries.get(date)?.source);
}

/**
 * The files that a save writes for an item's snapshots: each snapshot's RTF, and `snapshot.indexes`
 * with each entry given laid over the one for its date, every other byte as it was. It leaves out
 * a file that already holds its new text.
 *
 * @param project - The project's `.scriv` folder, and where the function reads its files from.
 * @param id - The item's ID.
 * @param snapshots - The snapshots' texts. None by default.
 * @returns Each file that changes, with its new text, the RTF in Latin-1, and what it holds now.
 * @throws {@link NotFoundError} When the item no longer has one of the snapshots.
 */
export async function snapshotTextFiles(
  { dir, files }: Pick<Project, 'dir' | 'files'>,
  id: string,
  snapshots: readonly SnapshotText[] = [],
): Promise<Map<string, SavedFile>> {
  const reads = files.promises;
  const changed = new Map<string, SavedFile>();
  for (const { date, rtf } of snapshots) {
    const file = path.join(snapshotsFolder(dir, id), snapshotFile(date));
    if (!(await isThere(reads, file))) {
      throw new NotFoundError('snapshot', `The item ${id} has no snapshot dated "${date}".`);
    }
    const current = latin1Text(await reads.readFile(file));
    if (current !== rtf) {
      changed.set(file, { content: rtf, current });
    }
  }
  const laid = new Map(
    snapshots.flatMap(({ date, indexed }) => (indexed === undefined ? [] : [[date, indexed]])),
  );
  const index = indexesOf(dir, id);
  if (laid.size === 0 || !(await isThere(reads, index))) {
    return changed;
  }
  const current = await utf8In(reads, index);
  const content = withEntries(current, laid);
  if (content !== current) {
    changed.set(index, { content, current });
  }
  return changed;
}

/** A `snapshot.indexes` text with each entry given laid over the one for its date. */
function withEntries(source: string, laid: ReadonlyMap<string, string>): string {
  const entries = indexEntries(source)
    .filter(({ snapshot: { date } }) => laid.has(date))
    .map(({ snapshot: { date }, span }) => ({
      from: span.start,
      to: span.end,
      text: laid.get(date)!,
    }));
  return spliced(source, entries);
}
