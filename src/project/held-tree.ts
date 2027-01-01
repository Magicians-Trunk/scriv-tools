/**
 * Files in memory: their names, folders, modes and contents, in a memory file system of
 * @magicians/filesystem that answers and refuses each look as node does.
 */
import { memoryFileSystem } from '@magicians/filesystem/memory';
import type { MemoryFileSystem } from '@magicians/filesystem/memory';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { viewOf } from './unread-files.ts';

/**
 * Where the memory file system keeps the files: a path from the top under `/absolute`, and any
 * other path under `/relative`, so that the two never meet.
 */
export const ABSOLUTE = '/absolute';
export const RELATIVE = '/relative';

/** What a write puts in a file before the file holds its own bytes. */
export const NO_BYTES = new Uint8Array();

/** The two folders at the top, which stay with no file in them. */
const TOPS: ReadonlySet<string> = new Set([ABSOLUTE, RELATIVE]);

/** Where the memory file system keeps a file or folder, by its path. */
export const placeOf = (file: string) =>
  file.startsWith('/') ? `${ABSOLUTE}${file}` : `${RELATIVE}/${file}`;

/** The one name of a file or folder, however its path is written, such as with a slash twice. */
export const nameOf = (at: string) => path.normalize(at).replace(/\/+$/, '');

/** The folder of a file or folder, by its one name. None at the top. */
function folderOf(name: string): string | undefined {
  const end = name.lastIndexOf('/');
  return end === -1 ? undefined : name.slice(0, end);
}

/** The entries of each folder that some files are in, each with one file that is at or in it. */
function entriesOf(files: Iterable<string>): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const folders = new Map<string, Map<string, string>>();
  for (const file of files) {
    let entry = file;
    let folder = folderOf(entry);
    while (folder !== undefined) {
      const entries = folders.get(folder);
      if (entries) {
        entries.set(entry, file);
        break;
      }
      folders.set(folder, new Map([[entry, file]]));
      entry = folder;
      folder = folderOf(entry);
    }
  }
  return folders;
}

/**
 * One change to a tree that has copies: the file, and what it held before. The tree itself keeps only
 * the last one, which is empty until the next change, so each lasts as long as a copy from before it.
 */
interface Change {
  file?: string;
  was?: Uint8Array;
  next?: Change;
}

/** The files that a copy came from, and the changes to them since. */
interface CopiedFrom {
  tree: HeldTree;
  since: Change;
}

/**
 * The tree of some files, each with what it holds. The tree holds the arrays themselves that it is
 * given, so that a file's bytes are in memory once, in however many copies. A tree that starts with
 * files, as that of a copy does, takes each in as a call looks at it, and all of them before the first
 * change. A copy that only reads looks at few, and each file costs time to take in.
 */
export class HeldTree {
  readonly constants: FileCalls['constants'];
  /** The memory file system, with each file that is not in `unplaced`. */
  private readonly placed: MemoryFileSystem['sync'];
  /** The files of `source` that the memory file system does not have yet. */
  private readonly unplaced: Set<string>;
  /** Where a copy reads each of those from. None once it has them all. */
  private source: CopiedFrom | undefined;
  /** What each folder holds of the files not taken in by the first look. */
  private entries: ReturnType<typeof entriesOf> | undefined;
  /** The next change, for the copies made before it. */
  private last: Change = {};
  /** Each file changed since the last copy was made. None before the first copy. */
  private changed: Set<string> | undefined;

  /**
   * @param files - The one name of each file that it starts with, which `source` has. None by default.
   * @param source - The files that it is a copy of. None by default.
   */
  constructor(files: Iterable<string> = [], source?: CopiedFrom) {
    const { sync, promises } = memoryFileSystem({ [ABSOLUTE]: null, [RELATIVE]: null });
    this.placed = sync;
    this.constants = promises.constants;
    this.unplaced = new Set(files);
    this.source = source;
  }

  /**
   * A copy of the tree as it is now, which shares what each file holds.
   *
   * @param files - The one name of each file in the tree.
   */
  copy(files: Iterable<string>): HeldTree {
    this.changed = new Set();
    return new HeldTree(files, { tree: this, since: this.last });
  }

  /** The memory file system with every file, for a change, or a call that can reach any of them. */
  get fs(): MemoryFileSystem['sync'] {
    this.place(this.unplaced);
    return this.placed;
  }

  /** The memory file system with what is at a path, for a call that looks at that path alone. */
  fsAt(at: string): MemoryFileSystem['sync'] {
    if (this.unplaced.size > 0) {
      const name = nameOf(at);
      // A file above the path refuses it in another way than a path where nothing is.
      for (let each: string | undefined = name; each !== undefined; each = folderOf(each)) {
        this.place([each]);
      }
      // One file in a folder is enough for the folder to be there.
      this.place(this.filesIn(name).slice(0, 1));
    }
    return this.placed;
  }

  /** The memory file system with each entry of a folder, for a call that lists it. */
  fsIn(folder: string): MemoryFileSystem['sync'] {
    const name = nameOf(folder);
    if (name === '' || name.startsWith('.')) {
      // These name a folder at the top, or one above it, which the paths of the files don't name.
      return this.fs;
    }
    if (this.unplaced.size > 0) {
      this.place(this.filesIn(name));
    }
    return this.fsAt(folder);
  }

  /** One file at or in each entry of a folder. None for what is no folder. */
  private filesIn(folder: string): string[] {
    this.entries ??= entriesOf(this.unplaced);
    return [...(this.entries.get(folder)?.values() ?? [])];
  }

  /** Takes in files that it does not have yet. */
  private place(files: Iterable<string>) {
    // Files often share a folder, and each look for one costs time.
    const made = new Set<string>();
    for (const file of files) {
      if (this.unplaced.has(file)) {
        const bytes = this.bytes(file);
        this.unplaced.delete(file);
        this.write(file, bytes, { made });
      }
    }
    if (this.unplaced.size === 0) {
      this.source = undefined;
    }
  }

  /** Writes a file, with the folders that it needs. The folders in `made` are there. */
  private write(
    file: string,
    bytes: Uint8Array,
    { mode, made = new Set() }: { mode?: number | undefined; made?: Set<string> },
  ) {
    const place = placeOf(file);
    const folder = path.dirname(place);
    if (!made.has(folder)) {
      this.placed.mkdirSync(folder, { recursive: true });
      made.add(folder);
    }
    this.placed.writeFileSync(place, NO_BYTES, mode === undefined ? {} : { mode });
    this.placed.holdBytesSync(place, bytes);
  }

  /** Puts a file in, with the folders that it needs. A `mode` goes on a new file. */
  put(file: string, bytes: Uint8Array, mode?: number) {
    this.place(this.unplaced);
    this.keep(file);
    this.write(file, bytes, { mode });
  }

  /** Keeps what a file holds before its first change after a copy, for the copies made before. */
  private keep(file: string) {
    if (!this.changed || this.changed.has(file)) {
      return;
    }
    this.changed.add(file);
    if (this.kind(file) === 'file') {
      this.last = Object.assign(this.last, { file, was: this.bytes(file), next: {} }).next;
    }
  }

  /** Gives a file that is there its bytes, as its first read found them, which is no write to it. */
  fill(file: string, bytes: Uint8Array) {
    this.place([file]);
    this.placed.holdBytesSync(placeOf(file), bytes);
  }

  /** What a file that is there holds, as a new array over the same memory. */
  bytes(file: string): Uint8Array {
    return this.source && this.unplaced.has(file)
      ? this.source.tree.bytesBefore(this.source.since, file)
      : this.placed.heldBytesSync(placeOf(file));
  }

  /** What a file held before some changes: what the first change to it replaced, or what it holds. */
  bytesBefore(changes: Change, file: string): Uint8Array {
    for (let change = changes; change.next; change = change.next) {
      if (change.file === file) {
        return viewOf(change.was!);
      }
    }
    return this.bytes(file);
  }

  /**
   * Takes a file away, and each folder that it leaves empty: a folder in memory is there only
   * while a file is in it.
   */
  drop(file: string) {
    const { fs } = this;
    this.keep(file);
    let place = placeOf(file);
    fs.rmSync(place);
    for (place = path.dirname(place); !TOPS.has(place); place = path.dirname(place)) {
      if (fs.readdirSync(place).length > 0) {
        return;
      }
      fs.rmdirSync(place);
    }
  }

  /** What is at a path: a file, a folder, or nothing. */
  kind(at: string): 'file' | 'folder' | undefined {
    try {
      return this.fsAt(at).statSync(placeOf(at)).isFile() ? 'file' : 'folder';
    } catch {
      return undefined;
    }
  }
}
