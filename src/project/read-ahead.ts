/**
 * What a save reads before it takes the project: the bytes of each file that it compares with the
 * model, and whether each linked image is there. The save compares them with no wait, so each
 * answer is the one that the files give at that moment.
 */
import { bytesIfThere } from './file-reads.ts';
import { LinkedImageLooks } from './linked-image-there.ts';
import type { LinkedFrom } from './linked-image-there.ts';
import type { FileReads } from './file-reads.ts';
import type { MemoryFiles } from './memory-files.ts';

/** An answer about a path, and the stamp of the file there as the question went out. */
interface Answer<T> {
  stamp: number | undefined;
  value: T;
}

/** Answers about paths, each asked ahead of the step that needs it. */
class Ahead<T> {
  readonly #files: MemoryFiles;
  readonly #ask: (paths: readonly string[]) => Promise<T[]>;
  readonly #answers = new Map<string, Answer<T>>();

  /**
   * @param files - The project's files.
   * @param ask - Asks the files about some paths, and gives an answer for each, in their order.
   */
  constructor(files: MemoryFiles, ask: (paths: readonly string[]) => Promise<T[]>) {
    this.#files = files;
    this.#ask = ask;
  }

  /** The stamp of the file at a path now. None for no file. */
  #stampOf(at: string): number | undefined {
    return this.#files.stamps().get(at);
  }

  /** Whether the answer about a path is there, and the file there is the one that it is about. */
  has(at: string): boolean {
    const answer = this.#answers.get(at);
    return answer !== undefined && answer.stamp === this.#stampOf(at);
  }

  /** The answer about a path, which `has` says is there. */
  get(at: string): T {
    return this.#answers.get(at)!.value;
  }

  /** Each of these paths that has no answer. */
  missing(paths: Iterable<string>): string[] {
    return [...new Set(paths)].filter((at) => !this.has(at));
  }

  /** Asks about some paths. An edit during the wait changes a file's stamp, so `has` then says no. */
  async bring(paths: readonly string[]): Promise<void> {
    const stamps = paths.map((at) => this.#stampOf(at));
    const values = await this.#ask(paths);
    for (const [index, at] of paths.entries()) {
      this.#answers.set(at, { stamp: stamps[index], value: values[index]! });
    }
  }
}

/** What a save read ahead of the step that takes the project. */
export interface ReadAhead {
  /** Each file's bytes, by its path. `undefined` for a file that is not there. */
  files: Ahead<Uint8Array | undefined>;
  /** Whether each linked image is there, by its path. */
  images: Ahead<boolean>;
}

/** The bytes of each file, read one after another. */
async function bytesOfEach(reads: FileReads, paths: readonly string[]) {
  const read: (Uint8Array | undefined)[] = [];
  for (const file of paths) {
    read.push(await bytesIfThere(reads, file));
  }
  return read;
}

/**
 * Nothing read yet of a project's files.
 *
 * @param from - The project, and where the images are that its text links to.
 * @returns What takes each answer in.
 */
export function readAhead(from: LinkedFrom): ReadAhead {
  const { files } = from.project;
  const looks = new LinkedImageLooks(from);
  return {
    files: new Ahead(files, (paths) => bytesOfEach(files.promises, paths)),
    images: new Ahead(files, (images) => looks.areThere(images)),
  };
}
