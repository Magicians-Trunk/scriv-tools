/**
 * Files held in memory by their path alone, whose bytes come with a first read. Each copy of the
 * files shares the record of such a file, so the bytes that one of them reads are there for each.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';

/** A file's size and modified time, as a look at where it came from found them. */
export interface FoundAs {
  /** Its size, in bytes. */
  size: number;
  /** The time of its last write, in milliseconds. */
  mtimeMs: number;
  /** The real path of the file, where the path is a link that leads out of the folder looked in. */
  leadsTo?: string;
}

/** Where files in memory came from, which reads each one as a call first needs it. */
export interface FileOrigin {
  /**
   * Reads a file, only if it is still as found.
   *
   * @param file - Its path in memory.
   * @param found - Its size and modified time as found. None where the files were not given them.
   * @returns Its bytes. A file that is gone, or no longer as found, rejects with an error that
   *   names the file and says why.
   */
  read(file: string, found: FoundAs | undefined): Promise<Uint8Array>;
  /** The files beside those that the project holds. None where an edit takes no picture from there. */
  outside?: OutsideFiles | undefined;
}

/** The files outside a project, where an edit finds the file of a new picture. */
export interface OutsideFiles {
  /** The look for one, and its read. */
  reads: Pick<FileCalls, 'stat' | 'readFile'>;
  /** Whether an edit that names one stops, in place of the read. */
  isRefused?: boolean | undefined;
  /** The full path of each that an edit read. The read of one adds it. */
  taken: Set<string>;
}

/** One file held by its path alone, until each of the copies that share it takes its bytes in. */
export interface UnreadFile {
  /** Its size and modified time as found. None where the files were not given them. */
  readonly found?: FoundAs | undefined;
  /** What the file holds. None before its first read. */
  bytes?: Uint8Array;
  /** The first read, while it runs. */
  reading?: Promise<Uint8Array> | undefined;
}

/** The last stamp given. Copies of files share it, so that no two contents have the same stamp. */
let lastStamp = 0;

/** A stamp that no content of a file has. */
export function nextStamp(): number {
  lastStamp += 1;
  return lastStamp;
}

/** Bytes as a new array over the same memory, so that a text kept with one goes with its reader. */
export const viewOf = ({ buffer, byteOffset, byteLength }: Uint8Array) =>
  new Uint8Array(buffer, byteOffset, byteLength);

/** Puts the bytes that a first read gave in their record. */
function fill(unread: UnreadFile, bytes: Uint8Array): Uint8Array {
  unread.bytes = bytes;
  return bytes;
}

/** Ends a first read, so that the next call reads again where this one failed. */
function endRead(unread: UnreadFile) {
  unread.reading = undefined;
}

/**
 * The first read of a file, from where it came from. Calls that need the file at the same time share
 * one read. A read that fails leaves the record as it was.
 */
export function firstRead(
  unread: UnreadFile,
  file: string,
  origin: FileOrigin,
): Promise<Uint8Array> {
  unread.reading ??= origin
    .read(file, unread.found)
    .then((bytes) => fill(unread, bytes))
    .finally(() => endRead(unread));
  return unread.reading;
}
