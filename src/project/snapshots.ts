/** `Snapshots/<id>.snapshots/`: a document's saved versions, each an RTF file named for its date. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { dateStamp } from '../xml/dates.ts';
import { diskCalls } from './local-files.ts';
import { latin1Bytes, latin1Text, textBytes, utf8Text } from './files.ts';
import type { FileReads } from './file-reads.ts';
import { isThere } from './file-reads.ts';
import { refuseLeavingWrites } from './leaving-link.ts';
import { stepOn } from './save-steps.ts';
import { inLockedTurn } from './turns.ts';
import * as path from 'pathe';
import { z } from 'zod';
import {
  attribute,
  element,
  newUnread,
  optionalTextChild,
  repeated,
  string,
  textChild,
} from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Unread } from '../xml/xml-codec.ts';
import { XmlFormatError, xmlOf } from '../xml/xml.ts';
import { refuseUnknown } from './unsupported.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { itemFolder, snapshotsFolder } from './item-folders.ts';

/** A saved version of a document, as its index lists it. */
export interface Snapshot {
  /** Its title. None for a snapshot taken untitled. */
  title?: string;
  /** The time of the snapshot, as Scrivener stamps a date: `2026-10-24 22:41:10 -0400`. */
  date: string;
  /** The IDs of the styles its RTF's markers number, comma-separated. */
  styleIds?: string;
}

const snapshot = element<Snapshot>('Snapshot', {
  title: optionalTextChild('Title', string),
  date: textChild('Date', string),
  styleIds: optionalTextChild('StyleIDs', string),
});

/** A snapshot's `index.xml`. */
export const snapshotsFile = element('Snapshots', {
  version: attribute('Version', string),
  snapshots: repeated(snapshot),
});

/** A snapshot's entry in `snapshot.indexes`, the search index Scrivener keeps of the snapshots. */
interface IndexedSnapshot {
  date: string;
  title?: string;
  text?: string;
}

const indexedSnapshot = element<IndexedSnapshot>('Snapshot', {
  date: attribute('Date', string),
  title: optionalTextChild('Title', string),
  text: optionalTextChild('Text', string),
});

/** A document's `snapshot.indexes`, which names its item by its binder ID. */
export const snapshotIndexesFile = element('SnapshotIndexes', {
  version: attribute('Version', string),
  binderId: attribute('BinderUUID', string),
  snapshots: repeated(indexedSnapshot),
});

/** A snapshot's date, as Scrivener stamps one. */
const SNAPSHOT_DATE =
  /^(?<day>\d{4}-\d{2}-\d{2}) (?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2}) (?<zone>[+-]\d{4})$/;

/** A second, in milliseconds: a snapshot's date names its file to the second. */
const SECOND_MS = 1000;

/** A snapshot's date as Scrivener stamps one, which the schema's message gives as its example. */
export const SNAPSHOT_DATE_EXAMPLE = '2026-11-12 09:30:00 -0500';

/** The schema of a snapshot's date, as Scrivener stamps one, such as {@link SNAPSHOT_DATE_EXAMPLE}. */
export const snapshotDateSchema = z
  .string()
  .regex(SNAPSHOT_DATE, `it takes a date and time with its zone, such as ${SNAPSHOT_DATE_EXAMPLE}`);

/**
 * The file a snapshot's date names, its zone with its sign, east of Greenwich as west of it:
 * `2026-10-24 22:41:10 -0400` is `2026-10-24-22-41-10-0400`, and `+0100` stays `+0100`. Any other
 * date stops.
 *
 * @param date - The snapshot's date, as Scrivener stamps one.
 * @returns The RTF file's name, such as `2026-10-24-22-41-10-0400.rtf`.
 * @throws {@link XmlFormatError} When the date is not in the form Scrivener stamps.
 */
export function snapshotFile(date: string): string {
  const parts = SNAPSHOT_DATE.exec(date)?.groups;
  if (!parts) {
    throw new XmlFormatError(`Unreadable snapshot date: "${date}"`);
  }
  const { day, hour, minute, second, zone } = parts;
  return `${day}-${hour}-${minute}-${second}${zone}.rtf`;
}

/**
 * A document's snapshots, oldest first as the index holds them.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem, such as a project's `files.promises`. The disk by default.
 * @returns The snapshots. None when the item has no snapshot index.
 * @throws Error When the index has no `<Snapshots>` element.
 */
export async function readSnapshots(
  dir: string,
  id: string,
  files: FileReads = diskCalls,
): Promise<Snapshot[]> {
  return await readIndex(path.join(snapshotsFolder(dir, id), 'index.xml'), files, newUnread());
}

/**
 * The snapshots an index holds. It notes in `unread` what the index holds that the model does
 * not, and an index whose bytes are not all UTF-8.
 */
export async function readIndex(
  file: string,
  files: FileReads,
  unread: Unread,
): Promise<Snapshot[]> {
  if (!(await isThere(files, file))) {
    return [];
  }
  const root = xmlOf(file, await files.readFile(file), snapshotsFile.name, { unread });
  return snapshotsFile.read(root, unread).snapshots;
}

/**
 * Whether the item already has a snapshot of this date: an entry in its index, or a file named for
 * the date, which another snapshot of it would write over.
 */
const hasSnapshot = async (
  folder: string,
  snapshots: Snapshot[],
  date: string,
  files: FileReads,
): Promise<boolean> =>
  snapshots.some((each) => each.date === date) ||
  (await isThere(files, path.join(folder, snapshotFile(date))));

/** An item's snapshot index that does not read, so the RTF files of its snapshots are not known. */
export class UnreadableSnapshotsError extends Error {
  /** The index's path. */
  readonly index: string;

  constructor(index: string, reason: string) {
    super(reason);
    this.name = 'UnreadableSnapshotsError';
    this.index = index;
  }
}

/**
 * The files Scrivener keeps for an item's snapshots that are there: each RTF its index names, the
 * index, and its search index `snapshot.indexes`.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param files - The file system to read from.
 * @returns The paths of the files. None when the item has no snapshots.
 * @throws {@link UnreadableSnapshotsError} When the index is not well-formed, has no `<Snapshots>`
 *   element, or names a date not in the form Scrivener stamps.
 * @throws Error What the read of the index throws, as `files` gives it.
 */
export async function snapshotFiles(dir: string, id: string, files: FileReads): Promise<string[]> {
  const folder = snapshotsFolder(dir, id);
  const index = path.join(folder, 'index.xml');
  let named: string[];
  try {
    named = (await readIndex(index, files, newUnread())).map(({ date }) => snapshotFile(date));
  } catch (unread) {
    if (unread instanceof XmlFormatError) {
      throw new UnreadableSnapshotsError(index, unread.message);
    }
    throw unread;
  }
  const there: string[] = [];
  for (const name of [...named, 'index.xml', 'snapshot.indexes']) {
    const file = path.join(folder, name);
    if (await isThere(files, file)) {
      there.push(file);
    }
  }
  return there;
}

/**
 * A snapshot's RTF.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param snapshot - The snapshot, by its date.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The disk by default.
 * @returns The RTF, read as Latin-1.
 * @throws Error When the date is not in the form Scrivener stamps, or the function cannot read the
 *   file.
 */
export async function snapshotText(
  dir: string,
  id: string,
  { date }: Pick<Snapshot, 'date'>,
  files: FileReads = diskCalls,
): Promise<string> {
  return latin1Text(await files.readFile(path.join(snapshotsFolder(dir, id), snapshotFile(date))));
}

/**
 * Adds a snapshot of a document's RTF, as Scrivener files one: its RTF file, named for its date,
 * and an entry last in the index. The date names the file, so an item has one snapshot of a date.
 * The function waits for a save of the project under way, and for a snapshot that another call
 * adds, takes or deletes there, so that neither writes over the other.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param added - The snapshot's title, date and style IDs, as the index lists it.
 * @param rtf - The RTF, written as Latin-1.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The function writes each file whole there. The disk by default.
 * @throws Error When the date is not in the form Scrivener stamps, or the index has no
 *   `<Snapshots>` element.
 * @throws {@link EditError} When the item already has a snapshot of that date: the function writes
 *   nothing then.
 * @throws {@link UnsupportedError} When the index holds what the library does not know, or bytes
 *   that are not UTF-8, which a write of it would change: the function writes nothing then.
 */
export function addSnapshot(
  dir: string,
  id: string,
  added: Snapshot,
  rtf: string,
  files: FileCalls = diskCalls,
): Promise<void> {
  return inLockedTurn(dir, files, async () =>
    writeSnapshotFiles(dir, await addedSnapshotFiles(dir, id, added, rtf, files), files),
  );
}

/** Writes a snapshot's files: its RTF in Latin-1, then its index. */
async function writeSnapshotFiles(
  dir: string,
  made: Map<string, string>,
  files: FileCalls,
): Promise<void> {
  await refuseLeavingWrites(files, dir, [...made.keys()]);
  for (const [file, text] of made) {
    const bytes = path.extname(file) === '.rtf' ? latin1Bytes(text) : textBytes(text);
    await stepOn(files, { kind: 'write', file, bytes });
  }
}

/** The files that `addSnapshot` writes, with their text, and nothing written. */
async function addedSnapshotFiles(
  dir: string,
  id: string,
  added: Snapshot,
  rtf: string,
  files: FileReads,
): Promise<Map<string, string>> {
  const folder = snapshotsFolder(dir, id);
  const file = path.join(folder, 'index.xml');
  const unread = newUnread();
  const held = await readIndex(file, files, unread);
  refuseUnknown(file, unread);
  if (await hasSnapshot(folder, held, added.date, files)) {
    throw new EditError(`The item ${id} already has a snapshot dated "${added.date}".`);
  }
  const snapshots = [...held, added];
  return new Map([
    [path.join(folder, snapshotFile(added.date)), rtf],
    [file, writeXml(snapshotsFile.write({ version: '1.0', snapshots }))],
  ]);
}

/**
 * Takes a snapshot of a document's text, and the styles its markers number, under a title. It
 * snapshots the `content.rtf` on disk, not a document held in memory. Scrivener names a snapshot's
 * file by its date to the second. So a snapshot taken in a second that the item already has one of
 * takes the next second that it has none of. Each keeps a file of its own. It waits for other work
 * on the project's files as `addSnapshot` does.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param title - The snapshot's title.
 * @param now - The time of the snapshot. Now by default.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The function writes each file whole there. The disk by default.
 * @param offset - The offset from UTC its date is written in, in minutes east of UTC. This machine's
 *   own offset by default.
 * @returns The files that the function wrote.
 * @throws {@link EditError} When the item has no text, as a snapshot keeps only an item's text: the
 *   function writes nothing then.
 * @throws Error When the function cannot read the item's `content.rtf`.
 */
export function takeSnapshot(
  dir: string,
  id: string,
  title: string,
  now = new Date(),
  files: FileCalls = diskCalls,
  offset?: number,
): Promise<string[]> {
  return inLockedTurn(dir, files, async () => {
    const made = await takenSnapshotFiles(dir, id, title, now, files, offset);
    if (made === undefined) {
      throw new EditError(`The item ${id} has no text. A snapshot keeps only an item's text.`);
    }
    await writeSnapshotFiles(dir, made, files);
    return [...made.keys()];
  });
}

/**
 * The files that a snapshot of a document's text adds, as `takeSnapshot` takes it, with nothing
 * written: its RTF, named for its date, and its index with the snapshot last. A save writes them
 * with the rest of its files.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param title - The snapshot's title.
 * @param now - The time of the snapshot.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem.
 * @param offset - The offset from UTC its date is written in, in minutes east of UTC. This machine's
 *   own offset by default.
 * @returns Each file with its text, the RTF to write in Latin-1. None when the item has no text, as
 *   a snapshot keeps only an item's text.
 * @throws Error When the function cannot read the item's `content.rtf`.
 * @throws {@link UnsupportedError} When the index holds what the library does not know, or bytes
 *   that are not UTF-8, which a write of it would change.
 */
export async function takenSnapshotFiles(
  dir: string,
  id: string,
  title: string,
  now: Date,
  files: FileReads,
  offset?: number,
): Promise<Map<string, string> | undefined> {
  const file = (name: string) => path.join(itemFolder(dir, id), name);
  const content = file('content.rtf');
  if (!(await isThere(files, content))) {
    return undefined;
  }
  const rtf = latin1Text(await files.readFile(content));
  const styles = file('content.styles');
  const styleIds = (await isThere(files, styles))
    ? { styleIds: utf8Text(await files.readFile(styles)).text }
    : {};
  const folder = snapshotsFolder(dir, id);
  const held = await readSnapshots(dir, id, files);
  let date = dateStamp(now, offset);
  let later = now.getTime();
  while (await hasSnapshot(folder, held, date, files)) {
    later += SECOND_MS;
    date = dateStamp(new Date(later), offset);
  }
  return addedSnapshotFiles(dir, id, { title, date, ...styleIds }, rtf, files);
}
