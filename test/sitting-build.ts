/**
 * What the two projects of the Scrivener sitting share as they are built: a new project in
 * files in memory, saves through the library, and items with their text. Each step is a call of
 * the library, as a command of the command line makes it.
 */
import * as path from 'node:path';
import { addBinderItem } from '../src/binder/binder-edit.ts';
import { findFormatFile } from '../src/compile/compile-format.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import { createProject } from '../src/project/new-project.ts';
import { countedIds } from './counted-ids.ts';
import type { SettingLocation } from '../src/compile/register/setting-write.ts';
import type { NewFrom } from '../src/project/project-ids.ts';
import { draftFolder, openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import type { ItemDocumentsChange, ProjectChanges } from '../src/project/save-types.ts';
import { NEUTRAL_DEVICE } from '../src/project/scrivx.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { recordedSource } from './sitting-ids.ts';

/** The folder the sitting's projects are made in, in memory. */
const SITTING_FOLDER = '/sitting';

/** The time each project says it was made and saved. */
const SITTING_TIME = new Date('2026-12-17T09:00:00Z');

/** The zone of the projects' dates: UTC, in minutes east of it. */
const SITTING_OFFSET = 0;

/** Convert rich text to MultiMarkdown, which a project of the sitting starts with off. */
export const NO_CONVERSION: SettingLocation = {
  id: 'text-to-markdown/bold-and-italic',
  at: 'CompileSettings/ProjectSettings/Options/ConvertRichTextToMMD',
};

/** A project of the sitting as it is built: the project, its files, and where its IDs come from. */
export interface Building {
  project: Project;
  files: MemoryFiles;
  newFrom: NewFrom;
}

/** A project of the sitting to read: the project and its files. */
export type SittingFiles = Pick<Building, 'project' | 'files'>;

/** The style of bold with italics, which a blank project had no style for as Scrivener opened these. */
const LATER_STYLE = 'Strong Emphasis';

/**
 * A new project, made as the library makes a blank one, with IDs that come from its name. Scrivener
 * compiled the committed projects, and the tests hold what it wrote. So a project of the sitting
 * keeps the styles that a blank one had then.
 *
 * @param name - The project's name, which its folder takes.
 */
export async function newSittingProject(name: string): Promise<Building> {
  const files = memoryFiles();
  const counted = countedIds(name);
  const newFrom = {
    ids: (of: string) => counted(recordedSource(of)),
    now: SITTING_TIME,
    offset: SITTING_OFFSET,
  };
  const project = await createProject(SITTING_FOLDER, name, NEUTRAL_DEVICE, files, newFrom);
  project.newFrom = newFrom;
  project.styles = project.styles.filter((style) => style.name !== LATER_STYLE);
  return { project, files, newFrom };
}

/**
 * Saves the changes, and reads the project again, as the next command of the command line does.
 *
 * @param building - The project. It holds the project as read again.
 * @param changes - What the save writes beside the project's own files.
 */
export async function saveStep(building: Building, changes: ProjectChanges = {}): Promise<void> {
  await saveProject(building.project, changes);
  building.project = await openInMemory(building.project.dir, building.files);
  building.project.newFrom = building.newFrom;
}

/** The Draft folder of the project. */
export const draftOf = ({ project }: Building): BinderItem => draftFolder(project);

/**
 * Adds an item last under its parent, as `item add` does.
 *
 * @param building - The project.
 * @param parent - The parent item, or `top` for the top of the binder.
 * @param title - The new item's title.
 * @param type - A text item, or a binder folder.
 */
export const addSittingItem = (
  { project }: Building,
  parent: BinderItem | 'top',
  title: string,
  type: 'Text' | 'Folder' = 'Text',
): BinderItem => addBinderItem(project, parent, { type, title });

/** The documents of a save, each by its item's binder ID. */
export type SittingDocuments = Map<string, ItemDocumentsChange>;

/** The files of a project, by their paths inside its folder. */
export function filesOf({ project, files }: SittingFiles): Map<string, Uint8Array> {
  return new Map(
    [...files.all()]
      .filter(([file]) => file.startsWith(`${project.dir}/`))
      .map(([file, bytes]) => [path.relative(project.dir, file), bytes]),
  );
}

/**
 * Turns off what the format that a new project starts with adds to MultiMarkdown: Pandoc's syntax,
 * and Convert to plain text. A compile of the sitting then shows only the settings that it names.
 *
 * @param building - The project.
 * @param name - The format's name.
 */
export async function usePlainMarkdown(building: Building, name: string): Promise<void> {
  const found = await findFormatFile(building.project, name);
  delete found.model.mmd!.usePandocSyntax;
  found.model.transformations!.plainTextConversion!.state = 'Off';
  await saveStep(building, { formats: [found] });
}
