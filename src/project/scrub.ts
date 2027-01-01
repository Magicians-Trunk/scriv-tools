/**
 * A scrubbed copy of a project, for a test fixture: without what Scrivener keeps for one person
 * or one sitting, and with no trace of the machine or the person that saved it.
 */
import * as path from 'pathe';
import { z } from 'zod';
import { EditError } from '../edit/edit-pieces.ts';
import { AlreadyThereError } from './already-there.ts';
import { filesUnderAsync, latin1Bytes, latin1Text, textBytes } from './files.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { diskCalls } from './local-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { isThere } from './file-reads.ts';
import { COMPILE_SETTINGS, writeInPlace } from './new-project.ts';
import { openProject } from './open-project.ts';
import { changedSteps, makeSteps } from './save-steps.ts';
import { isProjectFolder } from './project-names.ts';
import { NEUTRAL_DEVICE, writeScrivx } from './scrivx.ts';
import { isSittingFile } from './sitting-files.ts';
import {
  checkWordMap,
  swapRtfWords,
  swapSnapshotTitles,
  swapTextWords,
  wordMapSchema,
} from './scrub-words.ts';
import type { WordMap } from './scrub-words.ts';
import { swapMetadataWords } from './scrub-metadata.ts';
import { swapScrivxWords } from './scrub-scrivx.ts';
import { refuseUnknown } from './unsupported.ts';

/** Whether a scrubbed copy leaves out the file at this path in the project. */
const leftOut = (file: string) =>
  isSittingFile(file) ||
  (file.startsWith('Snapshots/') && path.basename(file) === 'snapshot.indexes');

/** A document's text or notes, or a snapshot's text, by its path in the project. */
const RTF = /^(?:Files\/Data\/[^/]+\/(?:content|notes)|Snapshots\/[^/]+\.snapshots\/[^/]+)\.rtf$/;
const SYNOPSIS = /^Files\/Data\/[^/]+\/synopsis\.txt$/;
const SNAPSHOT_INDEX = /^Snapshots\/[^/]+\.snapshots\/index\.xml$/;

/**
 * A file of the copy, its words swapped where it is a document's text, notes or synopsis, or a
 * snapshot's text or titles. Any other file of `Snapshots/` could hold words in a form the swap
 * does not know, so the scrub refuses it, and does not copy it with them.
 */
function swapped(file: string, bytes: Uint8Array, words: WordMap, missing: Set<string>) {
  if (RTF.test(file)) {
    return latin1Bytes(swapRtfWords(latin1Text(bytes), words, missing));
  }
  if (SYNOPSIS.test(file)) {
    return swapTextWords(bytes, words, missing);
  }
  // Latin-1 keeps every byte, and the words swapped are ASCII letters.
  if (SNAPSHOT_INDEX.test(file)) {
    return latin1Bytes(swapSnapshotTitles(file, latin1Text(bytes), words, missing));
  }
  if (file.startsWith('Snapshots/')) {
    throw new EditError(
      `${file} is not a snapshot's text or index, so scrub cannot swap its words.`,
    );
  }
  return bytes;
}

/** Words in alphabetical order, between commas. */
const sorted = (words: Set<string>) => [...words].toSorted().join(', ');

/** The schema of how to scrub a copy. */
export const scrubOptionsSchema = z.object({
  /**
   * Swaps the words of each document's text, notes and synopsis, and of each snapshot's text and
   * title, through this map. In the `.scrivx`, it swaps the words of the binder titles,
   * collections (and a saved search's text, its other settings as they were), keywords, section
   * types, labels, statuses, bookmarks, custom metadata (each field's title and list options, and
   * items' text values) and auto-complete words. In the compile settings, it swaps the words of the
   * metadata: the titles, the authors' names, and the values of the title page and of the
   * MultiMarkdown metadata. Nothing else changes. The names Scrivener's
   * Blank starter gives a project's top folders (Draft, Research and Trash, as the titles of those
   * folders only) and lists (Binder, Search Results, Heading, Sub-Heading, Section, Label, No Label
   * and the label colours, Status, No Status and the statuses) keep each word that the map does not
   * list as written. The scrub does not refuse those words. It swaps a saved search's text like
   * any other, so it refuses a word of that text that the map lacks, and names the search. In RTF
   * only the letters of the text change. Every control word, group and other byte stays as
   * Scrivener wrote it. A synopsis keeps its byte-order mark and any bytes that are not UTF-8.
   * Web addresses and placeholders stay as written. Where Scrivener's `<$Scr_Cs::N>` style markers
   * cut a word, the scrub swaps it whole when the map holds it whole, and part by part when it does
   * not.
   */
  words: wordMapSchema.optional(),
  /** The file system that holds both projects, in the promise form of @magicians/filesystem: the disk unless given. */
  fileSystem: z.custom<FileCalls>().optional(),
});

/** How to scrub a copy. See `scrubOptionsSchema`. */
export type ScrubOptions = z.infer<typeof scrubOptionsSchema>;

/**
 * A scrubbed copy of a project, made in memory, as `scrubProject` writes it. It writes nothing to
 * the file system.
 *
 * @param source - The project's `.scrivx` file, or the `.scriv` folder around it.
 * @param destination - The `.scriv` folder of the copy, which must not be there yet.
 * @param options - The words to swap, and the file system that holds both projects.
 * @returns The copy's folder, and the project's files in memory, which hold the copy as their
 *   changes.
 * @throws As `scrubProject` throws.
 */
export async function scrubbedCopy(
  source: string,
  destination: string,
  { words, fileSystem = diskCalls }: ScrubOptions = {},
): Promise<{ dir: string; files: MemoryFiles }> {
  const dir = path.resolve(destination);
  if (!isProjectFolder(dir)) {
    throw new EditError(`${dir} is not a .scriv folder.`);
  }
  if (await isThere(fileSystem, dir)) {
    throw new AlreadyThereError(dir);
  }
  const project = await openProject(source, fileSystem);
  const { files } = project;
  refuseUnknown('the project file', project.unsupported.scrivx);
  const projectFile = path.basename(project.file);
  const map = words === undefined ? undefined : checkWordMap(words);
  const missing = new Set<string>();
  const searches = new Map<string, Set<string>>();
  const scrivx = writeScrivx({
    ...project,
    ...(map && swapScrivxWords(project, map, missing, searches)),
    device: NEUTRAL_DEVICE,
    author: '',
  });
  const settings = map && swapMetadataWords(project, map, missing);
  const held = await filesUnderAsync(
    files.promises,
    project.dir,
    (file) =>
      file === projectFile ||
      leftOut(file) ||
      (settings !== undefined && file === COMPILE_SETTINGS),
  );
  const copied = held.map(
    ([file, bytes]) => [file, map ? swapped(file, bytes, map, missing) : bytes] as const,
  );
  if (missing.size > 0) {
    const named = [...searches].map(
      ([title, lacked]) => ` The saved search "${title}" searches for ${sorted(lacked)}.`,
    );
    throw new EditError(`The word map does not hold: ${sorted(missing)}.${named.join('')}`);
  }
  await files.writeAll([
    ...copied.map(([file, bytes]) => [path.join(dir, file), bytes] as const),
    ...(settings === undefined
      ? []
      : [[path.join(dir, COMPILE_SETTINGS), textBytes(settings)] as const]),
    [path.join(dir, `${path.basename(dir, '.scriv')}.scrivx`), textBytes(scrivx)],
  ]);
  return { dir, files };
}

/**
 * Writes a scrubbed copy of a project, for a test fixture. The copy's `.scrivx` gives `Mac` as the
 * device that saved it, which names no machine, and gives no author. The `.scrivx` takes the name
 * of the copy's folder. The copy leaves out what Scrivener keeps for one person or one sitting:
 * `Settings/ui.plist`, `Settings/ui-common.xml`, `Settings/recents.txt`, `QuickLook/`,
 * `Files/user.lock`, `Files/binder.autosave`, `Files/search.indexes`, `Files/writing.history`,
 * every backup, each snapshot's `snapshot.indexes`, and every `.DS_Store`, in none of which it
 * swaps words.
 * The scrub copies every other file byte for byte, but for the words that `options.words` swaps
 * (snapshots' text and titles, the `.scrivx`'s, and the compile's metadata, among them). It never changes the source. It
 * reads the source whole through the file system, and writes each file of the copy through the
 * same safe write as a save.
 *
 * @param source - The project's `.scrivx` file, or the `.scriv` folder around it.
 * @param destination - The `.scriv` folder to write the copy to, which must not be there yet.
 * @param options - The words to swap, and the file system that holds both projects.
 * @returns The copy's folder.
 * @throws EditError when `destination` is not a `.scriv` folder or is already there, or the word
 * map is not one, or does not hold every word (naming each saved search whose text holds one), or
 * the RTF holds a letter it swaps as an escape, or a file of `Snapshots/` is not a snapshot's text
 * or an index of plain titles, dates and style IDs. It writes nothing then.
 * @throws UnsupportedError when the `.scrivx` holds something the library cannot write back, or the
 * compile settings do and the map changes their metadata.
 * @example
 * ```ts
 * await scrubProject('Novel.scriv', 'test/fixtures/novel.scriv', { words: { novel: 'lorem' } });
 * ```
 */
export async function scrubProject(
  source: string,
  destination: string,
  options: ScrubOptions = {},
): Promise<string> {
  const { dir, files } = await scrubbedCopy(source, destination, options);
  const { fileSystem = diskCalls } = options;
  await writeInPlace(dir, fileSystem, () => makeSteps(files, fileSystem, changedSteps(files)));
  return dir;
}
