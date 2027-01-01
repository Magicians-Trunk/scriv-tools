/**
 * What keeps track of files in memory, below their promise form: the changes to them, their stamps,
 * and those held by their path alone. A tree (`HeldTree`) holds the files and their contents.
 */
import { firstRead, nextStamp, viewOf } from './unread-files.ts';
import type { FileOrigin, FoundAs, UnreadFile } from './unread-files.ts';
import { sameBytes } from './files.ts';
import { HeldTree, nameOf, NO_BYTES } from './held-tree.ts';

/** What changed in memory since the last ask: the files to write, and those to remove. */
export interface FileChanges {
  /** Each file written, by its path, with what it holds now. */
  written: Map<string, Uint8Array>;
  /** The path of each file removed. */
  removed: Set<string>;
}

/** One change to a file: its path, with what it holds from then on, or nothing for a removal. */
export type FileWrite = readonly [file: string, bytes: Uint8Array | undefined];

/** What stopped each first read that failed. */
const failedReads = new WeakSet<object>();

/**
 * Whether an error is a read of a file in memory that failed, rather than something wrong in what a
 * file holds. Such an error names its file, so code that takes an error for a damaged or missing
 * file must pass it on.
 *
 * @param failed - What a call stopped with.
 * @returns Whether it is what stopped a first read.
 */
export const isFailedRead = (failed: unknown): boolean => failedReads.has(Object(failed));

/** One content of one file, as a write or a look where it came from gives it. */
interface Content {
  /** A number that no other content has. */
  stamp: number;
  /** What it holds. None for a file held by its path alone. */
  bytes?: Uint8Array;
  /** The size and modified time that a look found it with, where nothing changed it since. */
  found?: FoundAs | undefined;
  /** The record of its first read, for a file held by its path alone. */
  unread?: UnreadFile;
}

/** The content of a file with its bytes. */
export const readContent = (bytes: Uint8Array): Content => ({
  stamp: nextStamp(),
  bytes: viewOf(bytes),
});

/** The content of a file held by its path alone. */
export const unreadContent = (found?: FoundAs): Content => ({
  stamp: nextStamp(),
  unread: { found },
});

/** A file as it was before the first change to it since a checkpoint. */
interface Before {
  content: Content | undefined;
  written: Uint8Array | undefined;
  removed: boolean;
  made: boolean;
}

/** The modified time that a look found, where one did. */
const mtimeOf = (found: FoundAs | undefined) => found && { mtimeMs: found.mtimeMs };

/** What every path inside a folder starts with. */
const inside = (folder: string) => `${nameOf(folder)}/`;

/** Puts a value in a set, or takes it out. */
function setIn(set: Set<string>, value: string, isIn: boolean) {
  if (isIn) {
    set.add(value);
  } else {
    set.delete(value);
  }
}

/** Puts a value in a map, or takes away what is there where there is none. */
function putIn<Value>(map: Map<string, Value>, key: string, value: Value | undefined) {
  if (value === undefined) {
    map.delete(key);
  } else {
    map.set(key, value);
  }
}

/**
 * The files by their paths, and the changes to them. A memory file system of their own holds them,
 * with their contents. A file held by its path alone is empty there until its first read. The
 * promise form of the files reads and changes them through it.
 */
export class HeldFiles {
  /** The files, in their folders. */
  readonly tree: HeldTree;
  /** The stamp of each file's content. */
  readonly stamps = new Map<string, number>();
  /** Each file held by its path alone, or whose bytes a first read has and the tree does not. */
  private readonly byPath = new Map<string, UnreadFile>();
  /** What a look found of each file read since, where nothing changed the file. */
  private readonly found = new Map<string, FoundAs>();
  readonly origin: FileOrigin | undefined;
  private changes: FileChanges = { written: new Map(), removed: new Set() };
  /**
   * The files that the first change since the last `takeChanges` made, so that where the files came
   * from has none of them.
   */
  private readonly made = new Set<string>();
  /** Each file as it was at the last checkpoint, while one is kept. */
  private kept: Map<string, Before> | undefined;

  /**
   * @param contents - Each file's path and content.
   * @param origin - Where the files came from. None where nothing reads them later.
   * @param tree - The files that they start with. None by default.
   */
  constructor(
    contents: Iterable<readonly [string, Content]>,
    origin: FileOrigin | undefined,
    tree = new HeldTree(),
  ) {
    this.tree = tree;
    this.origin = origin;
    for (const [file, content] of contents) {
      this.hold(nameOf(file), content);
    }
  }

  /** A copy of the files as they are now, with no changes yet, which shares their contents. */
  copy(): HeldFiles {
    const copy = new HeldFiles([], this.origin, this.tree.copy(this.stamps.keys()));
    for (const [file, stamp] of this.stamps) {
      copy.stamps.set(file, stamp);
    }
    for (const file of this.unread()) {
      copy.byPath.set(file, this.byPath.get(file)!);
    }
    for (const [file, found] of this.found) {
      copy.found.set(file, found);
    }
    return copy;
  }

  /** A file's content, as it is now. None for no file. */
  private contentOf(file: string): Content | undefined {
    const stamp = this.stamps.get(file);
    if (stamp === undefined) {
      return undefined;
    }
    const unread = this.unreadAt(file);
    return unread
      ? { stamp, unread }
      : { stamp, found: this.found.get(file), bytes: this.tree.bytes(file) };
  }

  /**
   * The record of a file that is still held by its path alone, if it is. Where its first read came,
   * through these files or a copy of them, the tree takes its bytes in here.
   */
  private unreadAt(file: string): UnreadFile | undefined {
    const unread = this.byPath.get(file);
    if (unread?.bytes) {
      this.tree.fill(file, unread.bytes);
      this.byPath.delete(file);
      putIn(this.found, file, unread.found);
      return undefined;
    }
    return unread;
  }

  /** The files at a path: the file itself, or each one in the folder. */
  filesAt(at: string): string[] {
    const [name, within] = [nameOf(at), inside(at)];
    return [...this.stamps.keys()].filter((file) => file === name || file.startsWith(within));
  }

  /**
   * Each file at a path, as `filesAt` gives it, with the path it has once `from` is `to`. None
   * where the two name the same place, since nothing moves.
   */
  moves(from: string, to: string): (readonly [string, string])[] {
    const [was, now] = [nameOf(from), nameOf(to)];
    return was === now
      ? []
      : this.filesAt(from).map((file) => [file, `${now}${file.slice(was.length)}`] as const);
  }

  /** The path of each file held by its path alone. */
  unread(): Set<string> {
    return new Set([...this.byPath.keys()].filter((file) => this.unreadAt(file)));
  }

  /** Whether a file is held by its path alone. */
  isUnread(file: string): boolean {
    return this.unreadAt(nameOf(file)) !== undefined;
  }

  /** A file's bytes. None for no file, or for one held by its path alone, which `readFirst` reads. */
  read(at: string): Uint8Array | undefined {
    const file = nameOf(at);
    return this.stamps.has(file) && !this.unreadAt(file) ? this.tree.bytes(file) : undefined;
  }

  /**
   * Reads a file held by its path alone from where it came from, which changes nothing but that
   * its bytes are there.
   *
   * @returns Its bytes.
   * @throws Error What stopped the read, as the origin gave it, or that the files have no origin.
   */
  async readFirst(at: string): Promise<Uint8Array> {
    const file = nameOf(at);
    try {
      if (!this.origin) {
        throw new Error(`scriv-tools did not read in the bytes of ${file}.`);
      }
      const bytes = await firstRead(this.byPath.get(file)!, file, this.origin);
      this.unreadAt(file);
      return viewOf(bytes);
    } catch (failed) {
      failedReads.add(Object(failed));
      throw failed;
    }
  }

  /**
   * What the memory file system does not have of a file: its modified time where a look found it and
   * nothing changed the file since, and the size found for a file held by its path alone.
   */
  facts(at: string): Partial<Pick<FoundAs, 'size' | 'mtimeMs'>> | undefined {
    const file = nameOf(at);
    const unread = this.unreadAt(file);
    const found = this.found.get(file);
    if (unread) {
      return { size: unread.found?.size ?? 0, ...mtimeOf(unread.found) };
    }
    return found && mtimeOf(found);
  }

  /** The real path of each file that a look found to be a link out of its folder, by the file's path. */
  leavingLinks(): Map<string, string> {
    const leaving = new Map<string, string>();
    for (const file of this.stamps.keys()) {
      const to = (this.unreadAt(file)?.found ?? this.found.get(file))?.leadsTo;
      if (to !== undefined) {
        leaving.set(file, to);
      }
    }
    return leaving;
  }

  /** Puts a content in a file's place, with the folders it needs. A `mode` goes on a new file. */
  private hold(file: string, content: Content, mode?: number) {
    this.tree.put(file, content.bytes ?? NO_BYTES, mode);
    this.note(file, content);
  }

  /** Keeps what the tree does not have of a file that is in it. */
  private note(file: string, { stamp, found, unread }: Content) {
    this.stamps.set(file, stamp);
    putIn(this.found, file, found);
    putIn(this.byPath, file, unread);
  }

  /**
   * Takes a file away, and each folder that it leaves empty: a folder in memory is there only
   * while a file is in it.
   */
  private drop(file: string) {
    if (this.stamps.delete(file)) {
      this.found.delete(file);
      this.byPath.delete(file);
      this.tree.drop(file);
    }
  }

  /**
   * Writes a file, as a change to write back. Its stamp stays when its bytes do. A `mode` goes on a
   * file that the write makes.
   */
  write(at: string, bytes: Uint8Array, mode?: number) {
    const file = nameOf(at);
    const was = this.contentOf(file);
    this.keep(file, was);
    const isNew = this.tree.kind(file) === undefined && !this.changes.removed.has(file);
    const isSame = was?.bytes !== undefined && sameBytes(was.bytes, bytes);
    const content = isSame ? was : readContent(bytes);
    this.hold(file, content, mode);
    if (isNew) {
      this.made.add(file);
    }
    this.changes.written.set(file, content.bytes!);
    this.changes.removed.delete(file);
  }

  /** Takes a file in as it is where the files came from, which is no change to write back. */
  takeIn(at: string, bytes: Uint8Array | undefined) {
    this.take(at, bytes && readContent(bytes));
  }

  /** Takes a file in by its path alone, as `takeIn` does, for a call that needs it to read. */
  takeInUnread(at: string, found: FoundAs) {
    this.take(at, unreadContent(found));
  }

  /** Puts a content in a file's place, or none, as no change to write back. */
  private take(at: string, content: Content | undefined) {
    const file = nameOf(at);
    this.keep(file);
    this.drop(file);
    if (content) {
      this.hold(file, content);
    }
    this.forget(file);
    this.changes.removed.delete(file);
  }

  /** Removes a file, as a change to write back, or a file held by its path alone. */
  remove(at: string) {
    const file = nameOf(at);
    this.keep(file);
    if (this.stamps.has(file)) {
      this.drop(file);
      this.changes.removed.add(file);
    }
    this.forget(file);
  }

  /**
   * Makes changes in order, each as `write` or `remove` makes it. Where one fails, the files go back
   * to how they were, so that they hold all of the changes or none.
   */
  writeAll(changes: Iterable<FileWrite>) {
    const since = new Map<string, Before>();
    try {
      for (const [at, bytes] of changes) {
        const file = nameOf(at);
        if (!since.has(file)) {
          since.set(file, this.before(file));
        }
        if (bytes) {
          this.write(file, bytes);
        } else {
          this.remove(file);
        }
      }
    } catch (failed) {
      this.takeBack(since);
      throw failed;
    }
  }

  /**
   * Removes a file as `remove` does, but with no change to write back for one made since the last
   * `takeChanges`, such as the temporary file of a whole write: where the files came from has none.
   */
  removeOrForget(file: string) {
    const wasMade = this.made.has(nameOf(file));
    this.remove(file);
    if (wasMade) {
      this.changes.removed.delete(nameOf(file));
    }
  }

  /** What changed since the last call to this, which starts again from nothing. */
  takeChanges(): FileChanges {
    this.kept = undefined;
    this.made.clear();
    const taken = this.changes;
    this.changes = { written: new Map(), removed: new Set() };
    return taken;
  }

  /** Keeps what each change from now on replaces. What it gives takes every file back. */
  checkpoint(): () => void {
    const since = new Map<string, Before>();
    this.kept = since;
    return () => {
      if (this.kept !== since) {
        return;
      }
      this.kept = undefined;
      this.takeBack(since);
    };
  }

  /** Takes files back to how they were. */
  private takeBack(since: ReadonlyMap<string, Before>) {
    // Each file goes first, so that a file and a folder that took its place never meet.
    for (const file of since.keys()) {
      this.drop(file);
    }
    for (const [file, was] of since) {
      this.goBack(file, was);
    }
  }

  /** Keeps a file as it is before its first change since the checkpoint. */
  private keep(file: string, content = this.contentOf(file)) {
    if (this.kept && !this.kept.has(file)) {
      this.kept.set(file, this.before(file, content));
    }
  }

  /** Forgets a write of a file. */
  private forget(file: string) {
    this.changes.written.delete(file);
    this.made.delete(file);
  }

  /** A file as it is now, to go back to. */
  private before(file: string, content = this.contentOf(file)): Before {
    return {
      content,
      written: this.changes.written.get(file),
      removed: this.changes.removed.has(file),
      made: this.made.has(file),
    };
  }

  /** Puts a file that is not there now back as it was, with any bytes read since. */
  private goBack(file: string, was: Before) {
    if (was.content) {
      this.hold(file, was.content);
    }
    setIn(this.changes.removed, file, was.removed);
    setIn(this.made, file, was.made);
    putIn(this.changes.written, file, was.written);
  }
}
