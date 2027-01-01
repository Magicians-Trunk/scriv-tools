/**
 * Project templates (`.scrivtemplate`): one XML file that names the template, with the whole
 * project zipped inside it as base64. The project says the same of itself in
 * `Settings/templateinfo.xml`, which can be out of date, so the library reads the outer file.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { unzipSync, zipSync } from 'fflate';
import * as path from 'pathe';
import { z } from 'zod';
import { projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { markupText } from '../rtf/markup.ts';
import { attribute, child, element, newUnread, string, text } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { NOT_UTF8, parseXml, readXmlAsync, wellFormed } from '../xml/xml.ts';
import {
  base64Bytes,
  base64Of,
  filesUnderAsync,
  finderFile,
  newId,
  textBytes,
  utf8Text,
} from './files.ts';
import type { FileReads } from './file-reads.ts';
import { diskCalls } from './local-files.ts';
import type { FileWrite } from './held-files.ts';
import { memoryFiles } from './memory-files.ts';
import { newProjectFolder, writeInPlace } from './new-project.ts';
import { flatten, openInMemory } from './project.ts';
import { scrivxLast } from './save-order.ts';
import type { Project } from './project.ts';
import type { ReadProject } from './open-project.ts';
import { templateFields, templateInfoFile } from './project-settings.ts';
import { saveProject } from './save.ts';
import { stepOn } from './save-steps.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';
import { filledDocuments, nameOrderSchema, templateAuthorSchema } from './template-placeholders.ts';
import { SEARCH_INDEX, searchIndexFile } from './search-index.ts';
import { uiStateFile } from './ui-state.ts';
import { refuseUnknown } from './unsupported.ts';

/** The schema of a template's icon: one of Scrivener's own by name, or an image file's bytes. */
const templateIconSchema = z.union([
  z.object({
    /** The name of one of Scrivener's own icons. */
    preset: z.string(),
  }),
  z.object({
    /** The bytes of an image file of the template's own. */
    image: z.custom<Uint8Array>((value) => value instanceof Uint8Array),
  }),
]);

/** The schema of what Save As Template asks for. */
export const templateInfoSchema = z.object({
  /** The template's title, as the template chooser shows it. */
  title: z.string(),
  /** The category that lists it: one of Scrivener's, or a name of its own. */
  category: z.string(),
  /** Its icon. */
  icon: templateIconSchema,
  /** Whether a project made from the template takes the template's styles. */
  includeStyles: z.boolean(),
});

/** What Save As Template asks for. See `templateInfoSchema`. */
export type TemplateInfo = z.infer<typeof templateInfoSchema>;

/** A template as read: what it says of itself, and its project's files by their path in it. */
export interface Template extends TemplateInfo {
  /** The name of the project folder inside, which means nothing. */
  name: string;
  /** The project's files, by their path inside its folder, folders and `._` files left out. */
  files: Map<string, Uint8Array>;
}

/** A template in a folder: what it says of itself, and its file. */
export interface ListedTemplate extends TemplateInfo {
  /** The `.scrivtemplate` file's path. */
  file: string;
}

/** The schema of how to make a project from a template. */
export const fromTemplateOptionsSchema = z.object({
  /**
   * The machine that makes it, by the name Scrivener gives it (`machineDevice()` where Node runs),
   * which its project file names in place of the machine that saved the template.
   */
  device: z.string(),
  /**
   * Whose details fill the template's placeholders. None by default, so only `projectName` and the
   * default phrases fill its placeholders.
   */
  author: templateAuthorSchema.optional(),
  /** The order `fullName` puts the first and last name in. The given name first by default. */
  nameOrder: nameOrderSchema.optional(),
  /**
   * Leaves every placeholder as written, as Scrivener does when a person holds Option at Create.
   */
  keepPlaceholders: z.boolean().optional(),
});

/** How to make a project from a template. See `fromTemplateOptionsSchema`. */
export type FromTemplateOptions = z.infer<typeof fromTemplateOptionsSchema>;

const BASE64 = 'Base64';
/** The categories Scrivener files its own templates under, by the name it writes. */
const BUILT_IN_CATEGORIES = ['Blank', 'Fiction', 'NonFiction', 'Scriptwriting', 'Miscellaneous'];
const TEMPLATE_INFO = 'Settings/templateinfo.xml';
const STYLES = 'Files/styles.xml';
/** What a project made from a template does not take from it: the binder's backups. */
const NOT_CARRIED = new Set(['Files/binder.backup', 'Files/binder.autosave']);
/** What a project holds only while it is in use, which a template does not carry. */
const IN_USE = new Set(['Files/user.lock', 'Settings/recents.txt']);

const templateFile = element('ScrivenerTemplate', {
  ...templateFields,
  project: child(
    element('ProjectZipData', { type: attribute('Type', string), data: text(string) }),
  ),
});

/** What both the template and the project inside it say of the template. */
function writtenFields({ title, category, icon, includeStyles }: TemplateInfo) {
  return {
    version: '1.0',
    title,
    category: BUILT_IN_CATEGORIES.includes(category)
      ? { custom: undefined, name: category }
      : { custom: category, name: 'Miscellaneous' },
    imageName: 'preset' in icon ? icon.preset : undefined,
    includeStyles: includeStyles ? true : undefined,
    customImage: 'image' in icon ? { type: BASE64, data: base64Of(icon.image) } : undefined,
  };
}

/**
 * Reads a template. It refuses a file that is not one.
 *
 * @param file - The `.scrivtemplate` file's path.
 * @param files - The file system that holds it, in the promise form of @magicians/filesystem. The
 *   disk by default.
 * @returns What the template says of itself, and its project's files.
 * @throws {@link EditError} When the file is not a project template: it holds bytes that are not
 *   UTF-8 or no template, misses what one holds, has no icon, or does not hold a `.scriv` folder.
 */
export async function readTemplate(file: string, files: FileReads = diskCalls): Promise<Template> {
  const refused = new EditError(`${file} is not a project template.`);
  // A template is UTF-8 XML. Read as text, a byte that is not UTF-8 would turn into U+FFFD, and a
  // template written from what the read gives back would not hold it.
  const { text: source, utf8 } = utf8Text(await files.readFile(file));
  if (!utf8) {
    throw new EditError(`${file} is not a project template: it holds ${NOT_UTF8}.`);
  }
  const root = parseXml(source, templateFile.name);
  if (!root) {
    throw refused;
  }
  const unread = newUnread();
  const held = templateFile.read(root, unread);
  const icon = held.customImage ?? held.imageName;
  if (unread.missing.size > 0 || icon === undefined) {
    throw refused;
  }
  let zipped: Record<string, Uint8Array>;
  try {
    zipped = unzipSync(base64Bytes(held.project.data));
  } catch {
    throw refused;
  }
  // A folder is an entry of its own in the zip, and a Mac can leave `._` files beside real ones.
  const entries = Object.entries(zipped).filter(
    ([name]) => !name.endsWith('/') && !path.basename(name).startsWith('._'),
  );
  const folder = entries[0]?.[0].split('/')[0] ?? '';
  if (!folder.endsWith('.scriv')) {
    throw refused;
  }
  return {
    title: held.title,
    category: held.category.custom ?? held.category.name,
    icon: typeof icon === 'string' ? { preset: icon } : { image: base64Bytes(icon.data) },
    includeStyles: held.includeStyles === true,
    name: path.basename(folder, '.scriv'),
    files: new Map(entries.map(([name, bytes]) => [name.slice(folder.length + 1), bytes])),
  };
}

/**
 * Writes a project as a template, to `file`: its files, but for its `user.lock`, recent items and
 * the Finder's `.DS_Store` files, with the template's details in `Settings/templateinfo.xml`. The
 * function writes its project file as the model writes it, with the device that the project names.
 *
 * @param project - The project's folder, and where the function reads its files from.
 * @param file - The `.scrivtemplate` file to write.
 * @param info - What the template says of itself.
 * @param files - The file system to write the template to, in the promise form of
 *   @magicians/filesystem. The function writes the file whole there. The disk by default.
 * @throws UnsupportedError when the project file holds what the library cannot write back.
 */
export async function writeTemplate(
  project: Pick<Project, 'dir' | 'file' | 'files'>,
  file: string,
  info: TemplateInfo,
  files: FileCalls = diskCalls,
): Promise<void> {
  const fields = writtenFields(info);
  const folder = path.basename(project.dir);
  const reads = project.files.promises;
  const held = new Map(
    await filesUnderAsync(reads, project.dir, (name) => IN_USE.has(name) || finderFile(name)),
  );
  const unread = newUnread();
  const root = await readXmlAsync(project.file, scrivxFile.name, reads, { unread });
  const scrivx = scrivxFile.read(root, unread);
  refuseUnknown('the project file', unread);
  held.set(path.relative(project.dir, project.file), textBytes(writeScrivx(scrivx)));
  held.set(TEMPLATE_INFO, textBytes(writeXml(templateInfoFile.write(fields))));
  const zip = zipSync(
    Object.fromEntries([...held].map(([name, bytes]) => [`${folder}/${name}`, bytes])),
  );
  const written = templateFile.write({ ...fields, project: { type: BASE64, data: base64Of(zip) } });
  await stepOn(files, { kind: 'write', file, bytes: textBytes(writeXml(written)) });
}

/**
 * The templates in a folder, by file name. The function reads one template after another, and
 * keeps what each says of itself, not its project's files.
 *
 * @param folder - The folder.
 * @param files - The file system that holds it, in the promise form of @magicians/filesystem. The
 *   disk by default.
 * @returns Each `.scrivtemplate` file in it, sorted by its name.
 * @throws {@link EditError} When one of them is not a project template.
 */
export async function listTemplates(
  folder: string,
  files: FileReads = diskCalls,
): Promise<ListedTemplate[]> {
  const names = (await files.readdir(folder)).filter(
    (name) => path.extname(name) === '.scrivtemplate',
  );
  const listed: ListedTemplate[] = [];
  for (const name of names.toSorted()) {
    const file = path.join(folder, name);
    const { title, category, icon, includeStyles } = await readTemplate(file, files);
    listed.push({ title, category, icon, includeStyles, file });
  }
  return listed;
}

/**
 * The files Scrivener makes again when they are gone, by the root element each holds. One is the
 * search index, which it rebuilds when something has gone awry, as File > Save and Rebuild Search
 * Indexes does. The other is the window state, which it resets once Close Project and Clear
 * Interface Settings has deleted it.
 */
const REMADE = new Map([
  [SEARCH_INDEX, searchIndexFile.name],
  ['Settings/ui-common.xml', uiStateFile.name],
]);

/**
 * Whether a template's file is one Scrivener makes again when it is gone, and does not parse: it
 * holds no root element, or is not well-formed XML. A project made from the template leaves it
 * out. The project carries one that parses, whatever it holds.
 */
function unparsedRemade(file: string, bytes: Uint8Array): boolean {
  const root = REMADE.get(file);
  return root !== undefined && !wellFormed(utf8Text(bytes).text, root);
}

/**
 * What a template's project file holds. It adds to `unread` what the library does not know, and
 * refuses a template that holds none.
 */
export function templateScrivx(template: Template, unread = newUnread()) {
  const source = template.files.get(`${template.name}.scrivx`);
  const read = source && utf8Text(source);
  const root = read && parseXml(read.text, scrivxFile.name);
  if (!root) {
    throw new EditError(`The template "${template.title}" holds no project.`);
  }
  if (!read.utf8) {
    unread.unknown.add(NOT_UTF8);
  }
  return scrivxFile.read(root, unread);
}

/**
 * The text of a template's first document, as it reads: the first text item in its binder's order,
 * a line for each paragraph, with its placeholders as written.
 *
 * @param template - The template, from `readTemplate`.
 * @returns The text. Empty when the template has no text item, or its first is empty.
 * @throws {@link EditError} When the template holds no project.
 */
export async function firstDocumentText(template: Template): Promise<string> {
  const first = flatten(templateScrivx(template).binder).find(({ type }) => type === 'Text');
  if (!first) {
    return '';
  }
  const dir = `/${template.name}.scriv`;
  const files = memoryFiles(
    [...template.files].map(([file, bytes]) => [path.join(dir, file), bytes]),
  );
  const { paragraphs } = await projectDocuments(dir, files).promises.text(first.id);
  return paragraphs.map(({ content }) => markupText(content)).join('\n');
}

/**
 * Creates a project called `name` in the folder `parent` from a template, and opens it.
 *
 * The project keeps what Scrivener keeps of its template: its binder IDs, its snapshots and its
 * `Settings/templateinfo.xml`, which Save As Template pre-fills from, every file byte for byte as
 * the template holds it. Its project file has an identifier of its own and names the machine that
 * makes it, not the template's. It takes no backups of the binder, which Scrivener writes on its
 * own save, nor a search index or window state that does not parse, which Scrivener makes again.
 * A template with its styles off gives it no styles file at all, and its documents' style markers
 * stay as written.
 *
 * @param parent - The folder for the project.
 * @param name - The project's name, without `.scriv`.
 * @param template - The template, from `readTemplate`.
 * @param options - The machine that makes it, whose details fill the placeholders, and whether to
 *   leave them as written.
 * @param files - The file system to write the project to, in the promise form of
 *   @magicians/filesystem. The function writes each file whole there, the project file last. The
 *   disk by default.
 * @returns The new project, open, its placeholders filled and saved unless the caller kept them. Its
 *   files are in memory, and a save writes them back to the file system.
 * @throws {@link EditError} When the name cannot be a project's, the project is already there, or
 *   the template holds no project.
 * @throws UnsupportedError when the template's project file holds what the library cannot write
 *   back. The function writes nothing then.
 *
 * @example
 * ```ts
 * const template = await readTemplate('Novel.scrivtemplate');
 * const project = await createFromTemplate('Writing', 'My Novel', template, {
 *   device: await machineDevice(),
 *   author: { firstName: 'Ada', lastName: 'Lovelace' },
 * });
 * ```
 */
export async function createFromTemplate(
  parent: string,
  name: string,
  template: Template,
  options: FromTemplateOptions,
  files: FileCalls = diskCalls,
): Promise<ReadProject> {
  // The project opens at its absolute path, so the files it is made in hold that path too.
  const dir = path.resolve(await newProjectFolder(parent, name, files));
  const projectFile = `${template.name}.scrivx`;
  const unread = newUnread();
  const scrivx = templateScrivx(template, unread);
  refuseUnknown('the project file', unread);
  // The function makes the project in memory first, so that a file the library cannot write back
  // stops it before it writes anything.
  const made = memoryFiles();
  const carried: FileWrite[] = [];
  for (const [held, bytes] of template.files) {
    if (NOT_CARRIED.has(held) || held === projectFile || unparsedRemade(held, bytes)) {
      continue;
    }
    // A template with its styles off gives the project no styles at all.
    if (held === STYLES && !template.includeStyles) {
      continue;
    }
    carried.push([path.join(dir, held), bytes]);
  }
  // The template's project file names the template and the machine that saved it. The new
  // project's names the project and its own machine.
  carried.push([
    path.join(dir, `${name}.scrivx`),
    textBytes(writeScrivx({ ...scrivx, identifier: newId(), device: options.device })),
  ]);
  await made.writeAll(carried);
  const project = await openInMemory(dir, made);
  if (!options.keepPlaceholders) {
    const order = options.nameOrder ?? 'given-first';
    const documents = await filledDocuments(project, options.author ?? {}, order);
    if (documents.size > 0) {
      await saveProject(project, { documents });
    }
  }
  await writeInPlace(dir, files, async () => {
    for (const [file, bytes] of scrivxLast([...made.all()])) {
      await stepOn(files, { kind: 'write', file, bytes });
    }
  });
  // The file system holds every file now, so the project's first save writes back none of them.
  made.takeChanges();
  return { ...(await openInMemory(dir, made)), files: made, fileSystem: files };
}
