/**
 * A binder section, an item and every item under it in order, copied from one project into another,
 * or into a new project. The copy loses nothing, so that the section compiles in its new project as
 * it did in the old one. It is Scrivener's copy of items between projects, which splits a project
 * up, and goes past it where Scrivener leaves behind what the target lacks.
 *
 * As Scrivener does, it carries the title, synopsis, text, notes, snapshots, bookmarks between the
 * copied items, custom metadata values, the icon, document goals and Include in Compile. It adds
 * the labels, statuses, keywords and list choices the items need. The copy drops a bookmark to an
 * item left behind, and a link to one, but keeps its words. The default template for subdocuments,
 * and the project settings that apply to an item, stay behind. The default subdocument section
 * type, which Scrivener leaves behind too, comes across, so the items under the folder still take
 * it. An item that took its type from a default above the section gets that type itself.
 *
 * Past Scrivener: each copied item keeps its binder ID, unless the target uses it. The text keeps
 * its RTF as the file holds it. The copy adds a style, section type or custom field that the target
 * lacks, with its definition. The target can have a style or section type under the same name, but
 * with another look. The copied one then goes in under the name with a number in brackets, such as
 * `Heading 3 (2)`. See `section-looks.ts`. The copy can take the place of a section already in the
 * target, so a section changed in another project goes back whole. A new project takes the source's
 * compile format and section types.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import type { BinderPlace } from '../binder/binder-place.ts';
import { BINDER_FOLDERS } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { findFormatFile, projectFormatFile, writeFormat } from '../compile/compile-format.ts';
import { lastUsedFormat } from '../compile/format-request.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { MULTIMARKDOWN } from '../compile/file-type.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { copyItems } from './copy-items.ts';
import { pathsUnder, textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import type { FileStep } from './file-step.ts';
import { makeSteps } from './save-steps.ts';
import { createProject, newProjectFolder, writeInPlace } from './new-project.ts';
import { pasteItems } from './paste-items.ts';
import { randomIds } from './project-ids.ts';
import type { IdSource } from './project-ids.ts';
import { draftFolder, flatten, indexBinder, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { removeStale } from './replaced-files.ts';
import { saveProject } from './save.ts';
import type { ItemDocumentsChange, ProjectChanges } from './save-types.ts';
import { formatSide } from './section-looks.ts';
import type { Added, MeaningLost } from './section-looks.ts';
import { sectionMatches } from './section-matches.ts';
import { listNames, listsAdded } from './section-lists.ts';
import type { ListsAdded } from './section-lists.ts';
import { sectionSettings, settingsDiffering } from './section-settings.ts';
import { inheritedType, levelIn, sectionTypes, typeCopy, unlistedTypes } from './section-types.ts';
import type { UnlistedType } from './section-types.ts';
import type { SettingDiffering } from './section-settings.ts';
import { showItem } from './shown-item.ts';
import { leftoversToRemove } from './sitting-files.ts';
import { refuseUnknown } from './unsupported.ts';

/** Where a copied section goes: at a place, or in the place of an item, which it replaces. */
export type SectionPlace =
  | BinderPlace
  | {
      /** The item that the copy takes the place of, with the items under it. */
      replace: BinderItem;
    };

/** What a section copy did, and what the save is to write of it. */
export interface CopiedSection {
  /** The copy's binder ID. */
  id: string;
  /** Each copy's text, notes and synopsis, for `saveProject`. */
  documents: Map<string, ItemDocumentsChange>;
  /** The target's formats the copy changed, for `saveProject`. */
  formats: FoundFormat[];
  /** The path of each of the copies' files written into the target. */
  written: string[];
  /** The path of each file of the replaced item that its copy, under the same ID, does not have. */
  removed: string[];
  /** The items the target already used the IDs of: each one's ID, and its copy's new ID. */
  renamed: [string, string][];
  /** The styles added to the target. */
  stylesAdded: Added[];
  /** The section types added to the target. */
  sectionTypesAdded: Added[];
  /** The layouts added to the target's format. */
  layoutsAdded: Added[];
  /** The custom fields added to the target, by title. */
  fieldsAdded: string[];
  /** The entries of the target's lists the copy added. */
  listsAdded: ListsAdded;
  /** How many bookmarks to items left behind the copy dropped, as Scrivener drops them. */
  bookmarksDropped: number;
  /** How many links to items left behind the copy took out, with their words kept. */
  linksOut: number;
  /**
   * In a new project, which has the source's own layouts, the titles that the compile writes with
   * other hashes than in the source.
   */
  titlesRehashed: string[];
  /** In a new project, the copied items whose section type the source does not list. */
  typesUnlisted: UnlistedType[];
  /**
   * The settings that reach every section, the compile panel's choices and the format's own
   * settings, that the target has otherwise: a copy can't carry them, so the section may compile
   * otherwise there.
   */
  settingsDiffering: SettingDiffering[];
  /**
   * The styles added whose MultiMarkdown meaning in the source's format, such as code span, the
   * target's format gives another style: a format gives each meaning one style, so the copy
   * can't carry it.
   */
  meaningsLost: MeaningLost[];
}

/** Takes the item out of the target, and gives back its place there. */
function takeOut(target: Project, item: BinderItem): BinderPlace {
  if (BINDER_FOLDERS.has(item.type)) {
    throw new EditError(
      `"${item.title}" is one of the binder's own folders, which a copy can't replace, so scriv-tools copied nothing.`,
    );
  }
  const parent = indexBinder(target.binder).parents.get(item);
  const siblings = parent?.children ?? target.binder;
  const index = siblings.indexOf(item);
  siblings.splice(index, 1);
  if (flatten([item]).some(({ id }) => id === target.templateFolderId)) {
    delete target.templateFolderId;
  }
  return parent ? { parent, index } : { index };
}

/**
 * Refuses a copy into the project it comes from, or into one that holds what the library does not
 * know, which its save would drop.
 */
function refuseTarget(source: Project, target: Project) {
  if (path.resolve(source.dir) === path.resolve(target.dir)) {
    throw new EditError(
      'The source and the target are the same project, so scriv-tools copied nothing.',
    );
  }
  refuseUnknown('the project file', target.unsupported.scrivx);
  refuseUnknown('the styles', target.unsupported.styles);
  refuseUnknown('the compile settings', target.unsupported.compileSettings);
}

/**
 * Copies a section, an item with every item under it in order, from one project into another: at
 * a place, or in the place of an item, which it replaces with the items under it. The target's
 * model takes the copy, and the function writes the copies' files. It gives back their documents
 * and the formats it changed, for the save. Nothing in the source changes.
 *
 * @param source - The project the section is in.
 * @param id - The section's binder ID.
 * @param target - The project it goes into, changed in place.
 * @param where - Where it goes.
 * @param options - With `removeLeftovers`, the copy goes ahead when writes cut short left files
 *   beside the target, for its save to remove them first, as `saveProject` takes the option.
 * @returns What the copy did, with what to save.
 * @throws {@link LeftoverWritesError} When writes cut short left files beside the target, and
 *   `options.removeLeftovers` is not set. The function writes no file then.
 * @throws {@link EditError} When the section is not there, or is one of the binder's own folders,
 *   when the two are one project, when the item to replace is one of the binder's own folders, or
 *   the place is not there, when the target has a custom field of the same title of another type,
 *   or when a style or section type needs a format the target lacks, or one not its own. The
 *   function writes no file then, and nothing may save the target's model, which is part changed.
 * @throws {@link UnsupportedError} When the target holds what the library does not know, which
 *   its save would drop, or a copied snapshot index does. The function writes no file then.
 */
export async function copySection(
  source: Project,
  id: string,
  target: Project,
  where: SectionPlace,
  options: Pick<ProjectChanges, 'removeLeftovers'> = {},
): Promise<CopiedSection> {
  return await copyInto(source, id, target, where, { ...options, sameTypes: false });
}

/**
 * Copies a section as `copySection` does. With `sameTypes`, the target holds the source's own
 * section types and layouts, so each item keeps its section type and the copy adds none.
 */
async function copyInto(
  source: Project,
  id: string,
  target: Project,
  where: SectionPlace,
  { removeLeftovers, sameTypes }: Pick<ProjectChanges, 'removeLeftovers'> & { sameTypes: boolean },
): Promise<CopiedSection> {
  await leftoversToRemove(target, removeLeftovers);
  refuseTarget(source, target);
  const copied = await copyItems(source, [id]);
  // The reads of both formats come before the first change to the target.
  const sourceSide = await formatSide(source);
  const targetSide = await formatSide(target);
  const typed = sectionTypes(source, indexBinder(source.binder).byId.get(id)!);
  const place = 'replace' in where ? takeOut(target, where.replace) : where;
  const index = indexBinder(target.binder);
  const level = levelIn(index, place.parent) + 1;
  const inherited = inheritedType(index, place.parent);
  // The copy matches everything the target takes for it before it writes a file.
  const { fieldsAdded, formatChanged, meaningsLost, styles, titlesRehashed, typesAdded, chosen } =
    await sectionMatches(sourceSide, targetSide, copied, { typed, id, level, sameTypes });
  const lists = listNames(target);
  const pasted = await pasteItems(target, copied, place, 'remove', {
    ids: 'kept',
    styleOf: styles.styleOf,
  });
  const copies = indexBinder(target.binder).byId;
  const copyOf = (item: string) => copies.get(pasted.copyIds.get(item)!)!;
  for (const item of copied.items) {
    typeCopy(target, chosen, copyOf, item, inherited);
  }
  const items = sameTypes ? flatten(copied.items) : [];
  const taken = sectionTypes(target, copyOf(id));
  const typesUnlisted = await unlistedTypes(source, items, typed, taken);
  const removed = 'replace' in where ? await removeStale(target, copied, pasted.copyIds) : [];
  return {
    id: pasted.ids[0]!,
    documents: pasted.documents,
    written: pasted.written,
    removed,
    formats: formatChanged ? [targetSide.format!] : [],
    renamed: [...pasted.copyIds].filter(([was, now]) => was !== now),
    stylesAdded: styles.added,
    sectionTypesAdded: typesAdded.sectionTypes,
    layoutsAdded: typesAdded.layouts,
    fieldsAdded,
    listsAdded: listsAdded(lists, listNames(target)),
    bookmarksDropped: pasted.bookmarksDropped,
    linksOut: pasted.linksOut,
    titlesRehashed,
    typesUnlisted,
    settingsDiffering: settingsDiffering(
      sectionSettings(source, sourceSide.format),
      sectionSettings(target, targetSide.format),
      meaningsLost,
    ),
    meaningsLost,
  };
}

/** A new project made from a section: the project, what the copy did, and the files written. */
export interface SectionProject {
  /** The new project, with the section in its Draft, its files in memory. */
  project: ProjectInMemory;
  /** What the copy did. */
  copied: CopiedSection;
  /** The path of each file written. */
  written: string[];
}

/**
 * Makes a new project compile as the source does, before its save, with nothing in its Draft. It
 * takes the source's section types and compile format, its choices for that format, and the compile
 * panel's options and replacements.
 *
 * @param source - The project to take them from.
 * @param project - The new project, changed in place.
 * @param files - The new project's files, which take the format.
 * @returns The new project's own format, for the save to delete, where the source's took its place.
 */
async function compileLike(
  source: Project,
  project: Project,
  files: MemoryFiles,
): Promise<FoundFormat[]> {
  draftFolder(project).children = [];
  project.sectionTypes = structuredClone(source.sectionTypes);
  if (!source.compileSettings) {
    return [];
  }
  const settings = project.compileSettings!;
  const blank = await findFormatFile(project);
  const theirs = await findFormatFile(source);
  const { type } = lastUsedFormat(source)!;
  const file = projectFormatFile(project, theirs.name);
  await files.writeAll([[file, textBytes(writeFormat(theirs))]]);
  const choices = source.compileSettings.formats.filter((held) => held.id === theirs.id);
  settings.formats = structuredClone(choices);
  if (type !== MULTIMARKDOWN) {
    settings.currentFileType = type;
  }
  settings.lastUsedFormats = { [type]: theirs.id };
  const { options, replacements } = source.compileSettings.projectSettings;
  settings.projectSettings.options = structuredClone(options);
  settings.projectSettings.replacements = structuredClone(replacements);
  return blank.file === file ? [] : [blank];
}

/** A project whose files are all in memory. */
export type ProjectInMemory = Project & {
  /** Its files, in memory. */
  files: MemoryFiles;
};

/**
 * Makes a new project that compiles as another does, with nothing in its Draft, for files to come
 * into. It takes the source's styles, section types, custom fields and compile format, its choices
 * for that format, and the compile panel's options and replacements. The section types, custom
 * fields and styles keep their IDs, so a rule or a setting that names one in the source names it
 * there too. The source's items, labels, statuses and keywords stay behind.
 *
 * @param source - The project to take them from. Nothing in it changes.
 * @param parent - The folder the project goes in.
 * @param name - The project's name.
 * @param device - The machine that makes it, as `createProject` takes it.
 * @returns The project, in memory alone. `files.takeChanges()` gives each file to write.
 * @throws {@link EditError} When the name can't be a project's.
 */
export async function newProjectLike(
  source: Project,
  parent: string,
  name: string,
  device: string,
): Promise<ProjectInMemory> {
  const files = memoryFiles();
  const project = await createProject(parent, name, device, files);
  const removedFormats = await compileLike(source, project, files);
  project.styles = structuredClone(source.styles);
  project.customFields = structuredClone(source.customFields);
  await saveProject(project, { removedFormats });
  return { ...project, files };
}

/**
 * Makes a new project from a section of another, as Scrivener splits a project up, and saves it. A
 * blank project, with no styles and no text of its own, takes the source's compile format, its
 * choices for that format, its section types, and the compile panel's options and replacements. So
 * the section compiles there as it does in the source. A title whose layout writes a hash for each
 * level takes those of its level in the new project. The section goes in its Draft, and is the item
 * it opens on. The function makes the project whole before it writes any file of it.
 *
 * @param source - The project the section is in.
 * @param id - The section's binder ID.
 * @param parent - The folder the project goes in.
 * @param name - The project's name.
 * @param device - The machine that makes it, as `createProject` takes it.
 * @param fileSystem - The file system to write the project to, through the same safe write as a
 *   save, in the promise form of @magicians/filesystem. None leaves the project in memory alone.
 * @param now - Its creation date.
 * @param ids - Where its own IDs come from, as `createProject` takes them. Random ones by default.
 * @param offset - The offset from UTC its dates are written in, as `createProject` takes it.
 * @returns The project, its files in memory, what the copy did, and the files written.
 * @throws {@link EditError} As `copySection` does, or when the name can't be a project's or a
 *   project is already there on the file system. The function writes nothing then.
 */
export async function newProjectFromSection(
  source: Project,
  id: string,
  parent: string,
  name: string,
  device: string,
  fileSystem?: FileCalls,
  now = new Date(),
  ids: IdSource = randomIds,
  offset?: number,
): Promise<SectionProject> {
  const folder = path.resolve(parent);
  const made = memoryFiles();
  const dir = await newProjectFolder(folder, name, fileSystem ?? made.promises);
  const project = await createProject(folder, name, device, made, { now, ids, offset });
  const removedFormats = await compileLike(source, project, made);
  project.styles = [];
  const where = { parent: draftFolder(project) };
  const copied = await copyInto(source, id, project, where, { sameTypes: true });
  await showItem(project, copied.id);
  const { documents, formats } = copied;
  // The project keeps the stamps it was made with, its ID from `ids` among them.
  await saveProject(project, { documents, formats, removedFormats, now, keepStamps: true });
  const written = (await pathsUnder(made.promises, dir)).map((file) => path.join(dir, file));
  const steps: FileStep[] = [];
  for (const file of written) {
    steps.push({ kind: 'write', file, bytes: await made.promises.readFile(file) });
  }
  if (fileSystem) {
    await writeInPlace(dir, fileSystem, () => makeSteps(made, fileSystem, steps));
    // The file system holds every file now, so the project's first save writes back none of them.
    made.takeChanges();
  }
  return {
    project: { ...(await openInMemory(dir, made)), files: made, fileSystem },
    copied,
    written,
  };
}
