/**
 * Files in memory in the promise form of @magicians/filesystem, over the files that
 * `HeldFiles` holds and its record of changes. A call that needs a file held by its path alone waits
 * for its first read. Each other call does its work at once, and answers as a promise.
 */
import type {
  AsBytes,
  AsText,
  FileCalls,
  FileStats,
  FolderEntry,
  OpenFile,
  RemoveOptions,
  WriteOptions,
} from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { textBytes } from './files.ts';
import type { FileWrite, HeldFiles } from './held-files.ts';
import { ABSOLUTE, nameOf, placeOf, RELATIVE } from './held-tree.ts';

/** The path that the caller knows a place in the memory file system by. */
const pathOf = (place: string): string =>
  place.startsWith(`${RELATIVE}/`)
    ? place.slice(RELATIVE.length + 1)
    : place.slice(ABSOLUTE.length) || '/';

/** Where a refusal quotes a path, the place of it in the memory file system. */
const QUOTED_PLACE = /(?<=')\/(?:absolute|relative)[^']*(?=')/gu;

/** The properties of a refusal that name a path, as node gives them. */
const NAMES_PATH = ['path', 'dest'];

/** Makes a call on the memory file system. A refusal names each path as the caller gave it. */
function asked<T>(call: () => T): T {
  try {
    return call();
  } catch (failed) {
    const refusal: Error = Object(failed);
    refusal.message = refusal.message.replace(QUOTED_PLACE, pathOf);
    for (const name of NAMES_PATH) {
      const place: unknown = Reflect.get(refusal, name);
      if (typeof place === 'string') {
        Reflect.set(refusal, name, pathOf(place));
      }
    }
    throw failed;
  }
}

/** A write's data as bytes of its own, so that no later change to the caller's reaches the file. */
const bytesOf = (data: Uint8Array | string) =>
  typeof data === 'string' ? textBytes(data) : new Uint8Array(data);

/** Two runs of bytes as one. */
function joined(one: Uint8Array, other: Uint8Array): Uint8Array {
  const both = new Uint8Array(one.length + other.length);
  both.set(one);
  both.set(other, one.length);
  return both;
}

/** A file or folder in memory held open. A sync has nothing to wait for. */
class OpenInMemory implements OpenFile {
  private readonly calls: MemoryCalls;
  private readonly file: string;

  constructor(calls: MemoryCalls, file: string) {
    this.calls = calls;
    this.file = file;
  }

  writeFile = (data: Uint8Array | string) => this.calls.append(this.file, bytesOf(data));

  async read(buffer: Uint8Array, offset: number, length: number, position: number) {
    const bytes = await this.calls.readFile(this.file);
    const read = bytes.subarray(position, position + length);
    buffer.set(read, offset);
    return { bytesRead: read.length };
  }

  async sync() {
    // The files are in memory alone.
  }

  async close() {
    // The memory file system holds nothing open.
  }
}

/** Files in memory, as the promise form of the file layer. */
export class MemoryCalls implements FileCalls {
  readonly constants: FileCalls['constants'];
  private readonly held: HeldFiles;

  constructor(held: HeldFiles) {
    this.held = held;
    this.constants = held.tree.constants;
  }

  /** A file's bytes, or the refusal of the memory file system where no file is. */
  private bytes(file: string): Uint8Array {
    return (
      this.held.read(file) ?? asked(() => this.held.tree.fsAt(file).readFileSync(placeOf(file)))
    );
  }

  /** What the memory file system keeps of a path, with what a look found of a file there. */
  private facts(at: string, kept: FileStats): FileStats {
    return { ...kept, ...this.held.facts(at) };
  }

  /** Refuses a path whose folder is not there. */
  private refuseNoFolder(at: string) {
    const folder = path.dirname(at);
    asked(() => this.held.tree.fsAt(folder).accessSync(placeOf(folder)));
  }

  readFile(file: string, options?: AsBytes): Promise<Uint8Array>;
  readFile(file: string, options: AsText): Promise<string>;
  async readFile(file: string, options?: AsBytes | AsText): Promise<Uint8Array | string> {
    const bytes = this.held.isUnread(file) ? await this.held.readFirst(file) : this.bytes(file);
    const asText = options === 'utf8' || options?.encoding === 'utf8';
    return asText ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) : bytes;
  }

  async writeFile(file: string, data: Uint8Array | string, options?: WriteOptions | 'utf8') {
    this.refuseNoFolder(file);
    const mode = options === 'utf8' ? undefined : options?.mode;
    asked(() => this.held.write(file, bytesOf(data), mode));
  }

  /** Makes changes as one step. Where one fails, its refusal names the path, and none is made. */
  async writeAll(changes: Iterable<FileWrite>) {
    asked(() => this.held.writeAll(changes));
  }

  appendFile = (file: string, data: string) => this.append(file, textBytes(data));

  /** Writes bytes after those a file holds, or a new file where there is none. */
  async append(file: string, bytes: Uint8Array): Promise<void> {
    if (this.held.isUnread(file)) {
      await this.held.readFirst(file);
      // It starts again, since the file may have changed while it waited.
      await this.append(file, bytes);
      return;
    }
    const before = this.held.tree.kind(file) === undefined ? new Uint8Array() : this.bytes(file);
    await this.writeFile(file, joined(before, bytes));
  }

  readdir(folder: string): Promise<string[]>;
  readdir(
    folder: string,
    options: { withFileTypes: true; recursive?: boolean },
  ): Promise<FolderEntry[]>;
  async readdir(
    folder: string,
    options?: { withFileTypes: true; recursive?: boolean },
  ): Promise<string[] | FolderEntry[]> {
    const fs = options?.recursive ? this.held.tree.fs : this.held.tree.fsIn(folder);
    if (!options) {
      return asked(() => fs.readdirSync(placeOf(folder)));
    }
    return asked(() => fs.readdirSync(placeOf(folder), options)).map((entry) => ({
      name: entry.name,
      parentPath: pathOf(entry.parentPath),
      isFile: () => entry.isFile(),
      isDirectory: () => entry.isDirectory(),
    }));
  }

  /**
   * What the memory keeps of a file or folder. A file held by its path alone has the size and
   * modified time that it was found with, and no size where the files were not given them.
   */
  stat = async (at: string): Promise<FileStats> =>
    this.facts(
      at,
      asked(() => this.held.tree.fsAt(at).statSync(placeOf(at))),
    );
  lstat = async (at: string): Promise<FileStats> =>
    this.facts(
      at,
      asked(() => this.held.tree.fsAt(at).lstatSync(placeOf(at))),
    );
  access = async (at: string) => asked(() => this.held.tree.fsAt(at).accessSync(placeOf(at)));
  realpath = async (at: string) =>
    pathOf(asked(() => this.held.tree.fsAt(at).realpathSync(placeOf(at))));
  chmod = async (at: string, mode: number) =>
    asked(() => this.held.tree.fs.chmodSync(placeOf(at), mode));

  async mkdir(folder: string, options?: { recursive?: boolean }) {
    const first = asked(() => this.held.tree.fs.mkdirSync(placeOf(folder), options));
    return first === undefined ? undefined : pathOf(first);
  }

  async rename(from: string, to: string) {
    const { held } = this;
    const isFile = held.tree.kind(from) === 'file';
    const there = held.tree.kind(to);
    if (there === 'folder' && nameOf(from) === nameOf(to)) {
      // The folder stays, as on a disk, however the two paths write its name.
      return;
    }
    const moved = held.moves(from, to);
    if (moved.length === 0 || (isFile && there === 'folder')) {
      // No file moves: the call is refused, or an empty folder moves, or everything stays.
      asked(() => held.tree.fs.renameSync(placeOf(from), placeOf(to)));
      return;
    }
    this.refuseNoFolder(to);
    const unread = moved.find(([file]) => held.isUnread(file));
    if (unread !== undefined) {
      await held.readFirst(unread[0]);
      // It starts again, since the files may have changed while it waited.
      await this.rename(from, to);
      return;
    }
    if (!isFile && there !== undefined) {
      // A folder takes the place of an empty folder alone.
      asked(() => held.tree.fs.rmdirSync(placeOf(to)));
    }
    for (const [file, moving] of moved) {
      held.write(moving, this.bytes(file));
      held.removeOrForget(file);
    }
  }

  async copyFile(from: string, to: string, mode?: number) {
    if (this.held.isUnread(from)) {
      await this.held.readFirst(from);
      // It starts again, since the files may have changed while it waited.
      await this.copyFile(from, to, mode);
      return;
    }
    const bytes = this.bytes(from);
    if (mode === this.constants.COPYFILE_EXCL && this.held.tree.kind(to) !== undefined) {
      asked(() => this.held.tree.fs.copyFileSync(placeOf(from), placeOf(to), mode));
    }
    await this.writeFile(to, bytes);
  }

  async open(at: string, flags: 'r' | 'w'): Promise<OpenFile> {
    await (flags === 'w' ? this.writeFile(at, '') : this.access(at));
    return new OpenInMemory(this, at);
  }

  async rm(at: string, options?: RemoveOptions) {
    const { held } = this;
    const kind = held.tree.kind(at);
    if (kind === 'file') {
      held.removeOrForget(at);
    } else if (kind === 'folder' && options?.recursive) {
      for (const file of held.filesAt(at)) {
        held.removeOrForget(file);
      }
      // The folder goes with its last file, so only one that held no file is still there.
      held.tree.fs.rmSync(placeOf(at), { recursive: true, force: true });
    } else {
      asked(() => held.tree.fs.rmSync(placeOf(at), options));
    }
  }

  async unlink(file: string) {
    if (this.held.tree.kind(file) === 'file') {
      this.held.removeOrForget(file);
    } else {
      asked(() => this.held.tree.fs.unlinkSync(placeOf(file)));
    }
  }

  rmdir = async (folder: string) => asked(() => this.held.tree.fs.rmdirSync(placeOf(folder)));

  readlink(at: string): Promise<string>;
  readlink(at: string, options: { encoding: 'buffer' }): Promise<Uint8Array>;
  /** Refuses each path, as a file system does for what is no link: the files hold none. */
  async readlink(at: string, options?: { encoding: 'buffer' }): Promise<string | Uint8Array> {
    const { fs } = this.held.tree;
    return asked(() =>
      options ? fs.readlinkSync(placeOf(at), options) : fs.readlinkSync(placeOf(at)),
    );
  }

  /** Refuses: what changed goes back as files, so the files hold no link. */
  async symlink(target: string, at: string): Promise<never> {
    const refusal = `EPERM: operation not permitted, symlink '${target}' -> '${at}'`;
    throw Object.assign(new Error(refusal), { code: 'EPERM' });
  }
}
