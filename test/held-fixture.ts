import * as fs from 'node:fs';
import * as path from 'node:path';
import { memoryFiles } from '../src/project/memory-files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';

/** A folder's files, read from disk once, for each test to take a copy of its own. */
export interface HeldFolder {
  /** The folder the files were read from. */
  dir: string;
  /** A new copy of the files in memory, by their paths under `dir`. */
  held: () => MemoryFiles;
  /**
   * Puts a copy of each file under `target` in `files`, such as a project's files in memory.
   *
   * @param files - Where the copies go.
   * @param target - The folder they go under.
   */
  putIn: (files: MemoryFiles, target: string) => Promise<void>;
  /**
   * Writes the files and folders under `target`, each file with its mode, empty folders too, as a
   * new git repository has, for a test that needs a folder, such as a git repository or a run of
   * the CLI. It writes through `node:fs`, which a test puts on the disk in memory. It writes each file by itself: the system's own copy
   * of a folder copies more than the bytes, and on an external disk takes up to a second a file.
   *
   * @returns `target`.
   */
  writeTo: (target: string) => string;
}

/** A file held by its path under the folder, with its bytes and its mode. */
interface HeldFile {
  file: string;
  bytes: Uint8Array;
  mode: number;
}

/**
 * Files in memory, each a copy of its own of the bytes held: for each test to change, from files a
 * test file holds for all its tests.
 *
 * @param held - Each file's path and bytes.
 * @returns The copies, with no changes yet.
 */
export function copiedFiles(held: Iterable<readonly [string, Uint8Array]>): MemoryFiles {
  return memoryFiles([...held].map(([file, bytes]) => [file, bytes.slice()]));
}

/**
 * Reads a folder once, for each test to change in memory or write out as a copy of its own: the
 * same bytes, without copying the folder for every test. Use it for a project a test file makes
 * once, and {@link heldFixture} for a fixture.
 *
 * @param dir - The folder.
 * @returns The folder's files, held.
 */
export function heldFolder(dir: string): HeldFolder {
  const found = fs.readdirSync(dir, { recursive: true, withFileTypes: true });
  const folders = found
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)));
  const files: HeldFile[] = found
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return {
        file: path.relative(dir, file),
        bytes: new Uint8Array(fs.readFileSync(file)),
        mode: fs.statSync(file).mode,
      };
    });
  return {
    dir,
    held: () => copiedFiles(files.map(({ file, bytes }) => [path.join(dir, file), bytes])),
    putIn: (into, target) =>
      into.writeAll(files.map(({ file, bytes }) => [path.join(target, file), bytes.slice()])),
    writeTo: (target) => {
      fs.mkdirSync(target, { recursive: true });
      for (const folder of folders) {
        fs.mkdirSync(path.join(target, folder), { recursive: true });
      }
      for (const { file, bytes, mode } of files) {
        fs.writeFileSync(path.join(target, file), bytes, { mode });
      }
      return target;
    },
  };
}

/** The fixtures' folder. */
const FIXTURES = path.join(import.meta.dirname, 'fixtures');

/**
 * A fixture project's files, read from disk once, for each test to change in memory or write out
 * as a copy of its own: the same bytes, without copying the folder for every test.
 *
 * @param name - The fixture's path under `test/fixtures`.
 * @returns The fixture's files, held.
 */
export function heldFixture(name: string): HeldFolder {
  return heldFolder(path.join(FIXTURES, name));
}

/** An RTF document of the fixtures: its text, and the first file under `test/fixtures` that holds it. */
export interface FixtureRtf {
  file: string;
  source: string;
}

/**
 * Every RTF document of every fixture, read from disk once, for a test file that checks each one:
 * each text once, as the first file that holds it, since two files of the same text read the same.
 *
 * @returns The documents, by the order of their files.
 */
export function fixtureRtf(): FixtureRtf[] {
  const byText = new Map<string, string>();
  for (const file of fs.readdirSync(FIXTURES, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.rtf')) {
      continue;
    }
    const source = fs.readFileSync(path.join(FIXTURES, file), 'latin1');
    if (!byText.has(source)) {
      byText.set(source, file);
    }
  }
  return [...byText].map(([source, file]) => ({ file, source }));
}

/**
 * Opens a project from a copy in memory of its folder, read through `node:fs`, which a test can
 * put on the disk in memory.
 *
 * @param input - The `.scrivx` file or the `.scriv` folder.
 * @returns The project, its files in memory.
 */
export async function heldProject(input: string): Promise<Project> {
  const folder = fs.statSync(input).isDirectory() ? input : path.dirname(input);
  return await openInMemory(input, heldFolder(folder).held());
}
