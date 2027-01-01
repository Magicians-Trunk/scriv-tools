/**
 * The disk in memory of scriv-tools' tests: a `MemoryDisk` under {@link DISK_FOLDER}. A test file
 * puts it in the place of `node:fs` and `node:fs/promises`, and so no test writes to the real disk:
 *
 *   vi.mock(import('node:fs'), async (real) => (await import('../../test/memory-node-fs.ts')).nodeFs(await real()));
 *
 * A call outside the folder reaches the real module, for what a test only reads, such as its
 * fixtures. It imports no module of the library's, so a test file can load it while it mocks one.
 */
import * as path from 'node:path';
import { MemoryDisk } from '@magicians/test-utils/memory-disk';
import type { FixtureFiles } from './fixture.ts';

type NodeFs = typeof import('node:fs');
type Promises = typeof import('node:fs/promises');

/** The made-up folder the disk in memory holds. It is not `MEMORY_FOLDER` of `fixture-folder.ts`. */
export const DISK_FOLDER = path.join(path.sep, 'memory-disk');

const disk = new MemoryDisk(DISK_FOLDER);

/** `node:fs` as the test file's mock gave it, which {@link onDisk} writes through. */
let mocked: NodeFs | undefined;

/** Empties the disk, for a test that starts anew. */
export const emptyDisk = (): void => disk.reset();

/** `node:fs`, with each call in {@link DISK_FOLDER} answered by the disk in memory. */
export function nodeFs(real: NodeFs): NodeFs {
  mocked = disk.sync(real);
  return mocked;
}

/** `node:fs/promises`, with each call in {@link DISK_FOLDER} answered by the disk in memory. */
export const nodePromises = (real: Promises): Promises => disk.promises(real);

/**
 * Puts a fixture project's files on the disk in memory, with the folders they are in. The test
 * file mocks `node:fs` with {@link nodeFs} first.
 *
 * @returns Its `.scriv` folder.
 */
export function onDisk({ dir, files }: FixtureFiles): string {
  for (const [file, bytes] of files.all()) {
    mocked!.mkdirSync(path.dirname(file), { recursive: true });
    mocked!.writeFileSync(file, bytes);
  }
  return dir;
}

/**
 * Every file on the disk in memory, by its path, with its bytes. The test file mocks `node:fs`
 * with {@link nodeFs} first.
 */
export function filesOnDisk(): Map<string, Uint8Array> {
  const found = mocked!.readdirSync(DISK_FOLDER, { recursive: true, encoding: 'utf8' });
  return new Map(
    found
      .map((file) => path.join(DISK_FOLDER, file))
      .filter((file) => mocked!.statSync(file).isFile())
      .map((file): [string, Uint8Array] => [file, mocked!.readFileSync(file)]),
  );
}

/**
 * Empties the disk in memory, then puts these files on it, with the folders they are in. The test
 * file mocks `node:fs` with {@link nodeFs} first.
 *
 * @param files - Each file's path and bytes, as {@link filesOnDisk} gives them.
 */
export function putOnDisk(files: Iterable<readonly [string, Uint8Array]>): void {
  emptyDisk();
  for (const [file, bytes] of files) {
    mocked!.mkdirSync(path.dirname(file), { recursive: true });
    mocked!.writeFileSync(file, bytes);
  }
}
