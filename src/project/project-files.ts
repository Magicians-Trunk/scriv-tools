/**
 * The files around a project's binder and documents, as typed data: window state, settings,
 * search index, checksums, and the backups of the binder. The library reads each one when it is
 * there, and writes it back, as Scrivener wrote it, only when its data changed.
 */
import { latin1Bytes, latin1Text, textBytes, utf8Text } from './files.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { bytesIfThere, isThere } from './file-reads.ts';
import type { FileReads } from './file-reads.ts';
import type { FileStep } from './file-step.ts';
import type { MemoryFiles } from './memory-files.ts';
import { makeSteps } from './save-steps.ts';
import { refuseChangedFiles } from './saved-over.ts';
import { heldOnDisk } from './turns.ts';
import * as path from 'pathe';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { readPlist, writePlist } from '../xml/plist.ts';
import type { PlistValue } from '../xml/plist.ts';
import {
  favoritesFile,
  folderSyncFile,
  preferencesFile,
  templateInfoFile,
  writingHistoryFile,
} from './project-settings.ts';
import { scrivxFile } from './scrivx.ts';
import type { Scrivx } from './scrivx.ts';
import { layChecksums, readChecksums, searchIndexFile } from './search-index.ts';
import type { Checksums } from './search-index.ts';
import { readIni, writeIni, writeJson } from '../xml/settings-forms.ts';
import type { IniSection, JsonValue } from '../xml/settings-forms.ts';
import { uiStateFile } from './ui-state.ts';
import { refuseUnknown } from './unsupported.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec, Unread } from '../xml/xml-codec.ts';
import { NOT_UTF8, parseXml, xmlOf } from '../xml/xml.ts';

/** What a codec reads. */
type Read<C> = C extends Codec<infer T> ? T : never;

/** The project's other files, each missing when the project has none. */
export interface ProjectFiles {
  /** `Files/version.txt`: the file format's version. */
  version?: number;
  /** `Settings/recents.txt`: the items last opened, newest first. */
  recents?: string[];
  /** `Files/Data/docs.checksum`: each file's checksum, by `<lowercase id>/<file>`. */
  checksums?: Checksums;
  /** `Files/search.indexes`: the index Scrivener searches the project by. */
  searchIndex?: Read<typeof searchIndexFile>;
  /** `Settings/ui-common.xml`: how the project's window was last shown, on every platform. */
  uiState?: Read<typeof uiStateFile>;
  /** `Settings/projectpreferences.xml`: the formatting a project keeps for itself. */
  preferences?: Read<typeof preferencesFile>;
  /** `Settings/favorites.xml`: what the "Move To" and "Append" menus put first. */
  favorites?: Read<typeof favoritesFile>;
  /** `Settings/templateinfo.xml`: the template's title, category and icon, and whether it brings its styles. */
  templateInfo?: Read<typeof templateInfoFile>;
  /** `Settings/User/folder-sync.settings`: Sync with External Folder. */
  folderSync?: Read<typeof folderSyncFile>;
  /** `Files/writing.history`: the words written each day. */
  writingHistory?: Read<typeof writingHistoryFile>;
  /** `Settings/ui.plist`: the Mac's window state. */
  uiPlist?: PlistValue;
  /** `Settings/pagesetup.plist`: the Mac's page setup. */
  pageSetup?: PlistValue;
  /** `Settings/template_compile.plist`: the compile a template starts with. */
  templateCompile?: PlistValue;
  /** `Settings/ui.ini`: Windows' window state. */
  uiIni?: IniSection[];
  /** `Settings/mobile.settings`: what iOS keeps. */
  mobileSettings?: JsonValue;
  /** `Settings/mobile-outline.states`: what iOS shows expanded. */
  mobileOutlineStates?: JsonValue;
  /** `QuickLook/Preview.html`: what the Mac's Quick Look shows. */
  preview?: string;
  /** The custom icons in `Icons/`, by file name. */
  icons?: string[];
  /**
   * What each XML file holds that its model does not, and each other file whose bytes are not all
   * UTF-8, by its place in the project.
   */
  unsupported: Map<string, Unread>;
}

const SEARCH_INDEX = 'Files/search.indexes';
const UI_STATE = 'Settings/ui-common.xml';
/** Where a project keeps its preferences, under its folder. */
export const PREFERENCES = 'Settings/projectpreferences.xml';
const FAVORITES = 'Settings/favorites.xml';
const TEMPLATE_INFO = 'Settings/templateinfo.xml';
const FOLDER_SYNC = 'Settings/User/folder-sync.settings';
const WRITING_HISTORY = 'Files/writing.history';

const PLISTS = [
  ['uiPlist', 'Settings/ui.plist'],
  ['pageSetup', 'Settings/pagesetup.plist'],
  ['templateCompile', 'Settings/template_compile.plist'],
] as const;

const JSONS = [
  ['mobileSettings', 'Settings/mobile.settings'],
  ['mobileOutlineStates', 'Settings/mobile-outline.states'],
] as const;

const VERSION = 'Files/version.txt';
const RECENTS = 'Settings/recents.txt';
const CHECKSUMS = 'Files/Data/docs.checksum';
const UI_INI = 'Settings/ui.ini';
const PREVIEW = 'QuickLook/Preview.html';

/**
 * The text of a file written in UTF-8, when the project has it. The function notes one whose
 * bytes are not all UTF-8 in `unsupported`, which refuses a write of it.
 */
async function utf8Of(
  reads: FileReads,
  dir: string,
  file: string,
  unsupported: ProjectFiles['unsupported'],
): Promise<string | undefined> {
  const bytes = await bytesIfThere(reads, path.join(dir, file));
  if (bytes === undefined) {
    return undefined;
  }
  const { text, utf8 } = utf8Text(bytes);
  if (!utf8) {
    const unread = newUnread();
    unread.unknown.add(NOT_UTF8);
    unsupported.set(file, unread);
  }
  return text;
}

/**
 * The checksums' text, when the project has them: in Latin-1, as a save writes them, so that every
 * byte comes back as Scrivener wrote it.
 */
async function checksumsOf(reads: FileReads, dir: string): Promise<string | undefined> {
  const bytes = await bytesIfThere(reads, path.join(dir, CHECKSUMS));
  return bytes && latin1Text(bytes);
}

/**
 * Reads the project's other files.
 *
 * @param dir - The project's `.scriv` folder.
 * @param store - Where the function reads the files from, such as a project's files in memory.
 * @returns What each file holds. A file the project does not have is missing. What an XML file
 *   holds that its model does not know, and bytes that are not UTF-8 in any file but the
 *   checksums, go in `unsupported`, by the file's path in the project.
 * @throws Error When the function cannot read a property list, JSON or XML file as one.
 * @throws Error What stopped a read of one of the files, as the files give it.
 */
export async function readProjectFiles(dir: string, store: MemoryFiles): Promise<ProjectFiles> {
  const reads = store.promises;
  const files: ProjectFiles = { unsupported: new Map() };
  const version = await utf8Of(reads, dir, VERSION, files.unsupported);
  if (version !== undefined) {
    files.version = Number(version);
  }
  const recents = await utf8Of(reads, dir, RECENTS, files.unsupported);
  if (recents !== undefined) {
    files.recents = recents.split('\n').filter((id) => id !== '');
  }
  const checksums = await checksumsOf(reads, dir);
  if (checksums !== undefined) {
    files.checksums = readChecksums(checksums);
  }
  const ini = await utf8Of(reads, dir, UI_INI, files.unsupported);
  if (ini !== undefined) {
    files.uiIni = readIni(ini);
  }
  const preview = await utf8Of(reads, dir, PREVIEW, files.unsupported);
  if (preview !== undefined) {
    files.preview = preview;
  }
  const icons = path.join(dir, 'Icons');
  if (await isThere(reads, icons)) {
    files.icons = (await reads.readdir(icons)).toSorted();
  }
  for (const [key, file] of PLISTS) {
    const source = await utf8Of(reads, dir, file, files.unsupported);
    if (source !== undefined) {
      files[key] = readPlist(source);
    }
  }
  for (const [key, file] of JSONS) {
    const source = await utf8Of(reads, dir, file, files.unsupported);
    if (source !== undefined) {
      files[key] = JSON.parse(source);
    }
  }
  await readXmlFiles(reads, dir, files);
  return files;
}

/** One XML file's data when the project has it. It notes what its model does not hold. */
async function readXmlFile<T>(
  reads: FileReads,
  dir: string,
  unsupported: ProjectFiles['unsupported'],
  file: string,
  codec: Codec<T>,
): Promise<T | undefined> {
  const full = path.join(dir, file);
  const bytes = await bytesIfThere(reads, full);
  if (bytes === undefined) {
    return undefined;
  }
  const unread = newUnread();
  unsupported.set(file, unread);
  return codec.read(xmlOf(full, bytes, codec.name, { order: codec.ordered, unread }), unread);
}

async function readXmlFiles(reads: FileReads, dir: string, files: ProjectFiles): Promise<void> {
  const read = <T>(file: string, codec: Codec<T>) =>
    readXmlFile(reads, dir, files.unsupported, file, codec);
  const searchIndex = await read(SEARCH_INDEX, searchIndexFile);
  if (searchIndex) {
    files.searchIndex = searchIndex;
  }
  const uiState = await read(UI_STATE, uiStateFile);
  if (uiState) {
    files.uiState = uiState;
  }
  const preferences = await read(PREFERENCES, preferencesFile);
  if (preferences) {
    files.preferences = preferences;
  }
  const favorites = await read(FAVORITES, favoritesFile);
  if (favorites) {
    files.favorites = favorites;
  }
  const templateInfo = await read(TEMPLATE_INFO, templateInfoFile);
  if (templateInfo) {
    files.templateInfo = templateInfo;
  }
  const folderSync = await read(FOLDER_SYNC, folderSyncFile);
  if (folderSync) {
    files.folderSync = folderSync;
  }
  const writingHistory = await read(WRITING_HISTORY, writingHistoryFile);
  if (writingHistory) {
    files.writingHistory = writingHistory;
  }
}

/**
 * Each file that `files` holds, as it would go to the disk. The function lays the checksums over
 * their file's text, `checksums`, so that every line that did not change stays as it is.
 */
function writtenFiles(files: ProjectFiles, checksums: string): Map<string, string> {
  const written = new Map<string, string>();
  const add = <T>(file: string, value: T | undefined, write: (held: T) => string) => {
    if (value !== undefined) {
      written.set(file, write(value));
    }
  };
  add(VERSION, files.version, String);
  add(RECENTS, files.recents, (ids) => ids.join('\n'));
  add(CHECKSUMS, files.checksums, (held) => layChecksums(checksums, held));
  add(UI_INI, files.uiIni, (sections) => writeIni(sections));
  add(PREVIEW, files.preview, (held) => held);
  for (const [key, file] of PLISTS) {
    add(file, files[key], writePlist);
  }
  for (const [key, file] of JSONS) {
    add(file, files[key], writeJson);
  }
  add(SEARCH_INDEX, files.searchIndex, (held) => writeXml(searchIndexFile.write(held)));
  add(UI_STATE, files.uiState, (held) => writeXml(uiStateFile.write(held)));
  add(PREFERENCES, files.preferences, (held) => writeXml(preferencesFile.write(held)));
  add(FAVORITES, files.favorites, (held) => writeXml(favoritesFile.write(held)));
  add(TEMPLATE_INFO, files.templateInfo, (held) => writeXml(templateInfoFile.write(held)));
  add(FOLDER_SYNC, files.folderSync, (held) => writeXml(folderSyncFile.write(held)));
  add(WRITING_HISTORY, files.writingHistory, (held) => writeXml(writingHistoryFile.write(held)));
  return written;
}

/**
 * Writes what changed since `readProjectFiles` read `files`, and gives the files written. A file
 * that holds what its model does not know stops it, and it writes nothing. What did not change
 * stays as it is, byte for byte, whatever wrote it, and so does each line of the checksums that
 * did not.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - The files, as read with `readProjectFiles` and then changed.
 * @param store - Where the function reads and writes the files, such as a project's files in memory.
 * @param fileSystem - The file system the project came from, which the function writes to first,
 *   through the promise form of @magicians/filesystem. None for files with nowhere else to go.
 * @returns The path of each file written.
 * @throws {@link UnsupportedError} When the read of a changed file found anything its model does
 *   not know, such as bytes that are not UTF-8, or anything missing.
 * @throws {@link ProjectBusyError} When another process still writes the project after some seconds.
 * @throws {@link ChangedSinceReadError} When one of the files is no longer on the file system as the
 *   project has it.
 */
export async function writeProjectFiles(
  dir: string,
  files: ProjectFiles,
  store: MemoryFiles,
  fileSystem?: FileCalls,
): Promise<string[]> {
  const changed = await changedFiles(dir, files, store);
  const steps = changed.map(([file, bytes]): FileStep => ({ kind: 'write', file, bytes }));
  await heldOnDisk([dir], fileSystem, async () => {
    if (fileSystem) {
      await refuseChangedFiles(dir, fileSystem, store, steps);
    }
    await makeSteps(store, fileSystem, steps);
  });
  return changed.map(([file]) => file);
}

/** Each file that changed since `readProjectFiles` read `files`, by its path, with its new bytes. */
async function changedFiles(
  dir: string,
  files: ProjectFiles,
  store: MemoryFiles,
): Promise<[string, Uint8Array][]> {
  const checksums = (await checksumsOf(store.promises, dir)) ?? '';
  const before = writtenFiles(await readProjectFiles(dir, store), checksums);
  const changed = [...writtenFiles(files, checksums)].filter(
    ([file, text]) => before.get(file) !== text,
  );
  for (const [file] of changed) {
    const unread = files.unsupported.get(file);
    if (unread) {
      refuseUnknown(file, unread);
    }
  }
  return changed.map(([file, text]) => [
    path.join(dir, file),
    file === CHECKSUMS ? latin1Bytes(text) : textBytes(text),
  ]);
}

/**
 * The project file a binder backup holds: `Files/binder.autosave` or `binder.backup`.
 *
 * @param file - The backup's path: a zip archive.
 * @param store - Where the function reads it from, such as a project's files in memory.
 * @returns The project file it holds: the first `.scrivx` in the archive.
 * @throws Error When the archive holds no `.scrivx` file, or that file holds no project.
 * @throws Error What stopped the read of the backup, as the files give it.
 */
export async function readBinderBackup(file: string, store: MemoryFiles): Promise<Scrivx> {
  const entries = Object.entries(unzipSync(await store.promises.readFile(file)));
  const held = entries.find(([name]) => name.endsWith('.scrivx'));
  if (!held) {
    throw new Error(`${file} holds no project file.`);
  }
  const root = parseXml(strFromU8(held[1]), 'ScrivenerProject');
  if (!root) {
    throw new Error(`${file} holds no project.`);
  }
  return scrivxFile.read(root, newUnread());
}

/**
 * Writes a binder backup that holds the project file's text, under its name.
 *
 * @param file - The backup's path.
 * @param name - The project file's name inside the archive.
 * @param scrivx - The project file's text.
 * @param store - Where the function writes it, such as a project's files in memory.
 */
export const writeBinderBackup = (
  file: string,
  name: string,
  scrivx: string,
  store: MemoryFiles,
): Promise<void> => store.writeAll([[file, zipSync({ [name]: strToU8(scrivx) })]]);
