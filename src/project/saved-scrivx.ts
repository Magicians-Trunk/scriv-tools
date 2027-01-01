/**
 * The project file as a save finds it on disk: its binder, read as its model, and its text as that
 * model writes it. Each save after the first finds the file it wrote last, so it starts from what
 * it wrote without parsing it again.
 */
import { isFileExtension, isItemId } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { dateStamp } from '../xml/dates.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { xmlOf } from '../xml/xml.ts';
import { utf8Text } from './files.ts';
import { idsOf } from './project-ids.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';
import { NO_WAY_PAST, UnsupportedError } from './unsupported.ts';

/** The project file as a save finds it. */
export interface SavedScrivx {
  binder: BinderItem[];
  /** Its text as its model writes it. */
  written: string;
}

/** The project file the last save wrote: its text, and the binder that reads back from it. */
let lastWritten: SavedScrivx | undefined;

/**
 * The model of each project file's bytes as a save read them, so that a save that looks at them
 * more than once parses them once.
 */
const models = new WeakMap<Uint8Array, SavedScrivx>();

/**
 * The project file as it is on disk, as its model: the one the last save wrote, when the
 * bytes are what it wrote, or else read from them. The library refuses one that gained an item ID
 * of another shape than a binder item's since the project opened, or a file extension that holds
 * a slash, as a save builds paths from them. Nothing changes the binder that it gives back.
 *
 * @param file - The project file's path.
 * @param bytes - Its bytes. `undefined` when it is not there, which stops the save.
 */
export function savedScrivx(file: string, bytes: Uint8Array | undefined): SavedScrivx {
  if (!bytes) {
    throw new Error(`No such file: ${file}`);
  }
  const known = models.get(bytes);
  if (known) {
    return known;
  }
  const { text, utf8 } = utf8Text(bytes);
  const saved = utf8 && lastWritten?.written === text ? lastWritten : readScrivx(file, bytes);
  const now = 'a write of the project file, which on disk now holds';
  for (const { id, metadata } of flatten(saved.binder)) {
    if (!isItemId(id)) {
      throw new UnsupportedError(`${now} the item ID "${id}"`, NO_WAY_PAST);
    }
    const extension = metadata?.fileExtension;
    if (extension !== undefined && !isFileExtension(extension)) {
      throw new UnsupportedError(`${now} the file extension "${extension}"`, NO_WAY_PAST);
    }
  }
  models.set(bytes, saved);
  return saved;
}

function readScrivx(file: string, bytes: Uint8Array): SavedScrivx {
  const read = scrivxFile.read(
    xmlOf(file, bytes, scrivxFile.name, { order: scrivxFile.ordered }),
    newUnread(),
  );
  return { binder: read.binder, written: writeXml(scrivxFile.write(read)) };
}

/**
 * Keeps the project file that a save wrote, with the binder that it came from, for the next save.
 *
 * @param written - The project file as the save wrote it, with a binder that nothing changes.
 */
export function keepWritten({ scrivx, binder }: StampedScrivx): void {
  lastWritten = { written: scrivx, binder };
}

/** The project file as a save writes it, and what it holds that the project takes after. */
export interface StampedScrivx {
  /** The project's stamps. */
  stamps: Pick<Project, 'modified' | 'modId'>;
  /** The binder with each item's stamps, as a copy that the project's later changes never reach. */
  binder: BinderItem[];
  /** The project file's text. */
  scrivx: string;
}

/**
 * The project file that a save writes, with the project's new stamps, or its own with `keepStamps`,
 * as the project is now.
 */
export function stampedScrivx(
  project: Project,
  {
    now,
    keepStamps,
    itemStamps,
  }: { now: Date; keepStamps: boolean | undefined; itemStamps: Map<BinderItem, string> },
): StampedScrivx {
  const { modified, modId, newFrom } = project;
  const stamps = keepStamps
    ? { modified, modId }
    : { modified: dateStamp(now, newFrom?.offset), modId: idsOf(project)('modId') };
  const binder = structuredClone(stampedItems(project.binder, itemStamps));
  return { stamps, binder, scrivx: writeScrivx({ ...project, ...stamps, binder }) };
}

/** A copy of the binder with the new stamps of the items given, for the project file to write. */
const stampedItems = (items: BinderItem[], stamps: Map<BinderItem, string>): BinderItem[] =>
  items.map((item) => ({
    ...item,
    modified: stamps.get(item) ?? item.modified,
    children: stampedItems(item.children, stamps),
  }));
