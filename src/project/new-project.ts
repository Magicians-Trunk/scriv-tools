/**
 * A new project. It starts from the blank project template (`blank/blank-template.ts`). It gives the new
 * project what must be its own: its name, its IDs and its dates. The template holds the rest: the
 * styles and compile format of a new project, and its one empty document. It makes the project in
 * files in memory, so a browser can do it.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { textBytes, utf8Text } from './files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { isThere } from './file-reads.ts';
import type { FileWrite } from './held-files.ts';
import type { FileReads } from './file-reads.ts';
import * as path from 'pathe';
import { blankTemplate } from './blank/blank-template.ts';
import { PROJECT_FORMATS } from '../compile/compile-format.ts';
import { compileXml, writeCompileXml } from '../compile/compile-xml.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { scrformat, writeScrformatOver } from '../compile/scrformat.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { dateStamp } from '../xml/dates.ts';
import { EditError, isBlank } from '../edit/edit-pieces.ts';
import { AlreadyThereError } from './already-there.ts';
import { flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { stylesFile, writeStyles } from './project-styles.ts';
import type { ProjectStyle } from './project-styles.ts';
import { writeScrivx } from './scrivx.ts';
import type { Scrivx } from './scrivx.ts';
import { showItem } from './shown-item.ts';
import { templateScrivx } from './template.ts';
import type { Template } from './template.ts';
import { newUnread } from '../xml/xml-codec.ts';
import type { Unread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { heldOnDisk } from './turns.ts';
import { randomIds } from './project-ids.ts';
import type { IdSource } from './project-ids.ts';

/** The format a new project compiles with until told otherwise: the GitHub format, one of its built-ins. */
export const NEW_PROJECT_FORMAT = 'GitHub';

/** Characters a project cannot have in its name, which is a folder's. */
const NOT_IN_A_NAME = /[/\\:]/;

const STYLES = 'Files/styles.xml';
export const COMPILE_SETTINGS = 'Settings/compile.xml';
const QUICK_LOOK = 'QuickLook/Preview.html';
const RECENTS = 'Settings/recents.txt';
/** What a new project's own identifier and its first save's ID are for, as an `IdSource` takes them. */
const IDENTIFIER = 'identifier';
const MOD_ID = 'modId';
/** What the template says of itself, which a new project does not hold. */
const TEMPLATE_INFO = 'Settings/templateinfo.xml';
/** The folder of the project's own compile formats, inside the project. */
const FORMATS_FOLDER = path.join(...PROJECT_FORMATS);

/** Whether a project can be called this. */
export const isProjectName = (name: string) => !isBlank(name) && !NOT_IN_A_NAME.test(name);

/** How Quick Look shows a project on a Mac, until Scrivener writes its own. */
const quickLook = (name: string) =>
  `<html>\n<head>\n<title></title>\n<meta charset="utf-8">\n</head>\n<body>\n<p>${name}</p>\n</body>\n</html>\n`;

/** An ID that a project gave: a UUID. Scrivener's own layouts and formats have names for IDs. */
export const PROJECT_ID = /^[0-9A-F]{8}(?:-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;

/** Text escaped for an HTML page. */
const htmlText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * New IDs for a project's own: each ID given gets a new one from `source`, the same each time it is
 * given. `renewed` gives the new ID of one given already. Both leave alone what is not one of the
 * project's own, such as Scrivener's built-in layouts and formats, which go by name.
 */
function idRenewal(source: IdSource = randomIds) {
  const ids = new Map<string, string>();
  const renew = (id: string) => {
    if (!PROJECT_ID.test(id)) {
      return id;
    }
    if (!ids.has(id)) {
      ids.set(id, source(id));
    }
    return ids.get(id)!;
  };
  return { renew, renewed: (id: string) => ids.get(id) ?? id };
}

type Renew = (id: string) => string;

/** A text file of the template, by its path inside the project. */
function templateText(template: Template, file: string): string {
  return utf8Text(template.files.get(file)!).text;
}

/**
 * The template's project file with IDs and dates of its own: its dates say `now`, in `offset`
 * minutes east of UTC, or in this machine's offset when there is none.
 */
function freshProjectFile(
  template: Template,
  now: Date,
  offset: number | undefined,
  renew: Renew,
  ids: IdSource,
): Scrivx {
  const scrivx = templateScrivx(template);
  const stamp = dateStamp(now, offset);
  const tomorrow = dateStamp(new Date(now.getTime() + 24 * 60 * 60 * 1000), offset);
  scrivx.identifier = ids(IDENTIFIER);
  scrivx.modified = stamp;
  scrivx.modId = ids(MOD_ID);
  for (const item of flatten(scrivx.binder)) {
    item.id = renew(item.id);
    item.created = stamp;
    item.modified = stamp;
  }
  for (const collection of scrivx.collections) {
    collection.id = renew(collection.id);
  }
  const { definitions, levels } = scrivx.sectionTypes;
  scrivx.sectionTypes = {
    definitions: definitions.map((type) => ({ ...type, id: renew(type.id) })),
    levels: {
      folders: levels.folders.map(renew),
      containers: levels.containers.map(renew),
      files: levels.files.map(renew),
    },
  };
  scrivx.targets.draft.deadline = stamp;
  scrivx.targets.session.nextResetDate = tomorrow;
  scrivx.targets.previousSession.date = stamp;
  scrivx.writingHistory.date = stamp;
  return scrivx;
}

/**
 * The template's compile format with IDs of its own, for itself, its layouts and its styles, and
 * the styles its Markdown settings name. Default, a new format's clean slate, has no styles, so its
 * Markdown settings name none.
 */
function freshFormat(written: string, renew: Renew): Scrformat {
  const format = scrformat.read(parseXml(written, scrformat.name, scrformat.ordered)!, newUnread());
  const mmd = format.mmd!;
  const renewOptional = (id: string | undefined) => (id === undefined ? id : renew(id));
  return {
    ...format,
    id: renew(format.id),
    sectionLayouts: format.sectionLayouts.map((layout) => ({ ...layout, id: renew(layout.id) })),
    styles: format.styles?.map((style) => ({ ...style, id: renew(style.id) })),
    mmd: {
      ...mmd,
      blockQuoteStyleId: renewOptional(mmd.blockQuoteStyleId),
      codeSpanId: renewOptional(mmd.codeSpanId),
      captionStyleId: renewOptional(mmd.captionStyleId),
    },
  };
}

/**
 * The template's compile settings for a project of this name, with the IDs its section types,
 * formats and layouts have now. Without `convertLinks`, they do not hold Convert links.
 */
function freshCompileSettings(
  template: Template,
  name: string,
  renewed: (id: string) => string,
  convertLinks: boolean,
): CompileXml {
  const settings = compileXml.read(compileSettingsOf(template), newUnread());
  const metadata = settings.projectSettings.metadata!;
  metadata.projectTitle = name;
  metadata.abbreviatedTitle = name;
  if (!convertLinks) {
    delete settings.projectSettings.options.convertLinksToMmd;
  }
  settings.formats = settings.formats.map((format) => ({
    ...format,
    id: renewed(format.id),
    sectionLayouts: format.sectionLayouts.map((layout) => ({
      ...layout,
      typeId: renewed(layout.typeId),
      layoutId: renewed(layout.layoutId),
    })),
  }));
  settings.lastUsedFormats = Object.fromEntries(
    Object.entries(settings.lastUsedFormats).map(([type, id]) => [type, renewed(id)]),
  );
  return settings;
}

/** The compile settings that a template holds. */
const compileSettingsOf = (template: Template) =>
  parseXml(templateText(template, COMPILE_SETTINGS), compileXml.name)!;

/** The compile settings of the blank project template, which a new project starts with. */
export const blankCompileSettings = () => compileSettingsOf(blankTemplate());

/** Where a new project called `name` goes in `parent`: a name no project can have, or a project there, stops it. */
export async function newProjectFolder(
  parent: string,
  name: string,
  files: Pick<FileReads, 'stat'>,
): Promise<string> {
  if (!isProjectName(name)) {
    throw new EditError(`A project cannot have the name "${name}".`);
  }
  const dir = path.join(parent, `${name}.scriv`);
  if (await isThere(files, dir)) {
    throw new AlreadyThereError(dir);
  }
  return dir;
}

/**
 * Writes a new project, unless another process made one at the same place meanwhile.
 *
 * @param dir - The new project's `.scriv` folder.
 * @param files - The file system that it goes to.
 * @param write - Writes its files.
 * @throws {@link AlreadyThereError} When a project is there by now. Nothing is written.
 * @throws {@link ProjectBusyError} When another process still writes one there after some seconds.
 */
export const writeInPlace = (
  dir: string,
  files: FileCalls,
  write: () => Promise<void>,
): Promise<void> =>
  heldOnDisk([dir], files, async () => {
    if (await isThere(files, dir)) {
      throw new AlreadyThereError(dir);
    }
    await write();
  });

/** Styles as a styles file holds them, each with an ID of its own, and its next style's ID too. */
function freshStyles(written: string, renew: Renew, unread: Unread): ProjectStyle[] {
  const { styles } = stylesFile.read(parseXml(written, stylesFile.name)!, unread);
  return styles.map((style) => ({
    ...style,
    id: renew(style.id),
    ...(style.next === undefined ? {} : { next: renew(style.next) }),
  }));
}

/** What a new project can start with, each with a default. */
export interface NewProjectOptions {
  /** When it is made, which its dates say. Now by default. */
  now?: Date;
  /** Where its own IDs come from. Random ones by default. */
  ids?: IdSource;
  /**
   * The offset from UTC its dates are written in, in minutes east of UTC, so they are the same on
   * every machine. This machine's own offset by default.
   */
  offset?: number | undefined;
  /** Whether its compile writes links as Markdown, and not as their words alone. True by default. */
  convertLinks?: boolean;
}

/**
 * Creates a project called `name` in the folder `parent`, from the blank project template, with
 * one empty document in its Draft, and opens it. Nothing is there first: an existing project
 * stops it.
 *
 * @param device - The machine that makes it, by the name Scrivener gives it (`machineDevice()`
 *   where Node runs), which its project file names as Scrivener's own new project does.
 * @param files - Where it makes the project's files: files in memory, which the caller then writes to
 *   a file system as a save does. It writes them as one step, so that where one fails, none is there.
 * @param options - Its time and IDs, and whether its compile converts links.
 */
export async function createProject(
  parent: string,
  name: string,
  device: string,
  files: MemoryFiles,
  { now = new Date(), ids = randomIds, offset, convertLinks = true }: NewProjectOptions = {},
): Promise<Project> {
  // The project opens at its absolute path, so the files it is made in hold that path too.
  const dir = path.resolve(await newProjectFolder(parent, name, files.promises));
  const template = blankTemplate();
  const { renew, renewed } = idRenewal(ids);
  const made: FileWrite[] = [];
  const write = (file: string, text: string) => made.push([path.join(dir, file), textBytes(text)]);
  const scrivx = { ...freshProjectFile(template, now, offset, renew, ids), device };
  const projectFile = `${template.name}.scrivx`;
  const unsupported = { scrivx: newUnread(), styles: newUnread(), compileSettings: newUnread() };
  for (const [file, bytes] of template.files) {
    if (file === projectFile || file === TEMPLATE_INFO) {
      continue;
    }
    const text = () => utf8Text(bytes).text;
    if (file === STYLES) {
      write(file, writeStyles({ styles: freshStyles(text(), renew, newUnread()), unsupported }));
    } else if (path.dirname(file) === FORMATS_FOLDER) {
      write(file, writeScrformatOver(text(), freshFormat(text(), renew)));
    } else if (file !== COMPILE_SETTINGS && file !== QUICK_LOOK) {
      made.push([path.join(dir, file), bytes]);
    }
  }
  write(`${name}.scrivx`, writeScrivx(scrivx));
  // The compile settings name the format and layouts, so they take their IDs once those have them.
  write(
    COMPILE_SETTINGS,
    writeCompileXml(freshCompileSettings(template, name, renewed, convertLinks), unsupported),
  );
  write(RECENTS, '');
  write(QUICK_LOOK, quickLook(htmlText(name)));
  await files.writeAll(made);
  const project = await openInMemory(dir, files);
  const [first] = project.binder.flatMap(({ children }) => children);
  await showItem(project, first!.id);
  return project;
}
