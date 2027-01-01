/**
 * A compile format as a `.scrformat` file outside the project: Scrivener's Export Format and Import
 * Formats. An import goes into the project's own formats, never anywhere else.
 */
import {
  findFormatFile,
  listFormats,
  projectFormatFile,
  readFormatFile,
} from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { fitCodeBlocks } from './code-blocks-setting.ts';
import type { Scrformat } from './scrformat.ts';
import type { MmdSettings } from './scrformat-parts.ts';
import type { LayoutFormatting, SectionLayoutModel } from './scrformat-layouts.ts';
import {
  FormatNameError,
  formatNameProblem,
  refuseFormatName,
  sharesFormatName,
} from './format-naming.ts';
import { idsOf } from '../project/project-ids.ts';
import type { IdSource } from '../project/project-ids.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { Project } from '../project/project.ts';
import { refuseUnknown } from '../project/unsupported.ts';
import { styleRoles } from '../markdown/style-mapping.ts';

/** A format's `.scrformat` file, as an export gives it. */
export interface ExportedFormat {
  /** The format's name, which names the file. */
  name: string;
  /** The file's bytes. */
  bytes: Uint8Array;
}

/**
 * One of the project's formats as a `.scrformat` file: the bytes of its file in the project, as
 * they are, so the export loses nothing that scriv-tools does not know.
 *
 * @param project - The project.
 * @param format - The format's name, file name or path. Without one, the format last used.
 * @returns The format's name and its file's bytes.
 */
export async function exportFormat(project: Project, format?: string): Promise<ExportedFormat> {
  const found = await findFormatFile(project, format);
  return { name: found.name, bytes: await project.files.promises.readFile(found.file) };
}

/**
 * A `.scrformat` file taken into the project's own formats under a new ID, as Scrivener's import
 * gives one. So it shares no ID with a format of the project, nor with the one it came from. It
 * takes the name given, or else its own, or else its file's. It does not become the format the
 * project compiles with.
 *
 * A name that the project already has stops it, in any capitals, so the import never writes over a
 * format of the project. A format that holds what scriv-tools does not know stops it too, since a
 * write of it would lose that. Only a save writes it, as one file of its own. A format whose code
 * blocks style has a code fence comes in with its code blocks setting off. It gets a style for each
 * of the project's styles for code in a language, as a copy does. A format matches the project's
 * styles by name alone.
 *
 * @param project - The project.
 * @param file - The `.scrformat` file's path.
 * @param files - The file system that holds that file, in the promise form of
 *   @magicians/filesystem, such as files in memory's `promises`.
 * @param name - The name the format takes in the project, in place of its own.
 * @param onWarning - Hears when the import takes a format's code blocks setting off, and why its
 * code blocks take no language when it lacks a language's style.
 * @returns The format, to save.
 * @throws {@link FormatNameError} When the project already has a format of that name, or it is empty.
 * @throws {@link UnsupportedError} When the format holds what scriv-tools does not know.
 */
export async function importFormat(
  project: Project,
  file: string,
  files: FileReads,
  name?: string,
  onWarning?: (warning: string) => void,
): Promise<FoundFormat> {
  const read = await readFormatFile(file, files);
  const held = await listFormats(project);
  const taken = name ?? read.name;
  const format = imported(read, taken, refuseFormatName(project, taken, held), idsOf(project));
  fitCodeBlocks(project, format, styleRoles(project), onWarning);
  return format;
}

/** A format read from a file, under its name in the project and a new ID, to save to `target`. */
function imported(read: FoundFormat, name: string, target: string, ids: IdSource): FoundFormat {
  refuseUnknown(`the compile format "${name}"`, read.unsupported);
  const id = ids(`format ${name}`);
  read.model.name = name;
  read.model.id = id;
  return { ...read, name, id, file: target };
}

/** A `.scrformat` file to import, and the name it takes in the project in place of its own. */
export interface FormatImport {
  file: string;
  name?: string;
}

/** Why a file of an import cannot take a name, when it cannot. */
function nameProblem(
  project: Project,
  name: string,
  held: FoundFormat[],
  before: FoundFormat[],
): string | undefined {
  const problem = formatNameProblem(project, name, held);
  if (problem !== undefined || !sharesFormatName(project, name, before)) {
    return problem;
  }
  return `Another file of this import takes the name "${name}".`;
}

/**
 * Several `.scrformat` files taken into the project's own formats at once, as Scrivener's Import
 * Formats takes them. Each takes the name given for it, or else its own, and a new ID, as
 * {@link importFormat} takes one. A name the project has, or one a file before it takes, stops them
 * all, so a save writes all of them or none. The error names each such file. Each format whose code
 * blocks style has a code fence comes in with that setting off. Each gets a style for each of the
 * project's languages, as {@link importFormat} gives one.
 *
 * @param project - The project.
 * @param imports - The `.scrformat` files, in the order they import, each with its name if given.
 * @param files - The file system that holds those files, in the promise form of
 *   @magicians/filesystem, such as files in memory's `promises`.
 * @param onWarning - Hears when the import takes a format's code blocks setting off, and why a
 * format's code blocks take no language when it lacks a language's style.
 * @returns The formats, to save.
 * @throws {@link FormatNameError} When a name is taken or empty, a line for each file with one.
 * @throws {@link UnsupportedError} When a format holds what scriv-tools does not know.
 */
export async function importFormats(
  project: Project,
  imports: readonly FormatImport[],
  files: FileReads,
  onWarning?: (warning: string) => void,
): Promise<FoundFormat[]> {
  const held = await listFormats(project);
  const formats: FoundFormat[] = [];
  const problems: string[] = [];
  for (const { file, name } of imports) {
    const read = await readFormatFile(file, files);
    const taken = name ?? read.name;
    const problem = nameProblem(project, taken, held, formats);
    if (problem === undefined) {
      formats.push(imported(read, taken, projectFormatFile(project, taken), idsOf(project)));
    } else {
      problems.push(`${file}: ${problem}`);
    }
  }
  if (problems.length > 0) {
    throw new FormatNameError(problems.join('\n'));
  }
  const roles = styleRoles(project);
  for (const format of formats) {
    fitCodeBlocks(project, format, roles, onWarning);
  }
  return formats;
}

/** The format's settings that name a style by its ID. */
const STYLE_REFERENCES = [
  'blockQuoteStyleId',
  'codeBlockStyleId',
  'codeSpanId',
  'captionStyleId',
  'pageTitleStyleId',
] as const satisfies (keyof MmdSettings)[];

/** The parts of a layout's formatting whose samples name format styles by their IDs. */
const SAMPLES = [
  'title',
  'titlePrefix',
  'titleSuffix',
  'metadata',
  'synopsis',
  'notes',
  'text',
  'subtitles',
] as const satisfies (keyof LayoutFormatting)[];

/** Each layout's or style's ID, by its name. */
const idsByName = (held: readonly { name: string; id: string }[]) =>
  new Map(held.map(({ name, id }) => [name, id]));

/** A layout's prefix or suffix, with its styles under the IDs given for them. */
const restyledSide = <Side extends NonNullable<SectionLayoutModel['prefix' | 'suffix']>>(
  side: Side,
  rename: (id: string) => string,
): Side => ({
  ...side,
  document: { ...side.document, styleIds: side.document.styleIds.map(rename) },
});

/** A layout's formatting, with each sample's styles under the IDs given for them. */
function restyledFormatting(
  formatting: LayoutFormatting,
  styleId: ReadonlyMap<string, string>,
): LayoutFormatting {
  const restyled = { ...formatting };
  for (const part of SAMPLES) {
    const sample = restyled[part];
    if (sample?.styleIds) {
      restyled[part] = { ...sample, styleIds: sample.styleIds.map((id) => styleId.get(id) ?? id) };
    }
  }
  return restyled;
}

/** A format's MultiMarkdown settings, with each style they name under the ID given for it. */
function restyledMmd(mmd: MmdSettings, styleId: ReadonlyMap<string, string>): MmdSettings {
  const restyled = { ...mmd };
  for (const setting of STYLE_REFERENCES) {
    const id = restyled[setting];
    if (id !== undefined) {
      restyled[setting] = styleId.get(id) ?? id;
    }
  }
  return restyled;
}

/**
 * Another format's design, as a copy holds it: under the copy's name and ID. Each layout and each
 * style takes the ID of the copy's layout or style of the same name, and each setting that names
 * a style follows it.
 */
export function designedAs(
  copy: Pick<FoundFormat, 'name' | 'id' | 'model'>,
  model: Scrformat,
): Scrformat {
  const layoutIds = idsByName(copy.model.sectionLayouts);
  const copyStyleIds = idsByName(copy.model.styles ?? []);
  const styleId = new Map(
    (model.styles ?? []).map(({ name, id }) => [id, copyStyleIds.get(name) ?? id]),
  );
  const renamed = (id: string) => styleId.get(id) ?? id;
  const designed: Scrformat = {
    ...model,
    name: copy.name,
    id: copy.id,
    sectionLayouts: model.sectionLayouts.map((layout) => ({
      ...layout,
      id: layoutIds.get(layout.name) ?? layout.id,
      ...(layout.formatting && { formatting: restyledFormatting(layout.formatting, styleId) }),
      ...(layout.prefix && { prefix: restyledSide(layout.prefix, renamed) }),
      ...(layout.suffix && { suffix: restyledSide(layout.suffix, renamed) }),
    })),
  };
  if (model.styles) {
    designed.styles = model.styles.map((style) => ({ ...style, id: styleId.get(style.id)! }));
  }
  if (model.mmd) {
    designed.mmd = restyledMmd(model.mmd, styleId);
  }
  return designed;
}

/**
 * A project's copy of a built-in format, given back the built-in's design from its `.scrformat`
 * file. It keeps the copy's name, ID and file, so the project's choices for it stay. A layout or
 * style of the built-in takes the ID of the copy's layout or style of the same name, so the
 * section types the project gave it stay too. The project's choice of a layout the built-in does not have goes.
 * Only a save writes it.
 *
 * @param project - The project.
 * @param copy - The project's copy of the built-in.
 * @param file - The built-in's `.scrformat` file.
 * @param files - The file system that holds that file, in the promise form of
 *   @magicians/filesystem, such as files in memory's `promises`.
 * @returns The copy with the built-in's design, to save.
 */
export async function resetFormat(
  project: Project,
  copy: FoundFormat,
  file: string,
  files: FileReads,
): Promise<FoundFormat> {
  const { unsupported, model: read } = await readFormatFile(file, files);
  const model = designedAs(copy, read);
  const kept = new Set(model.sectionLayouts.map(({ id }) => id));
  const choices = project.compileSettings?.formats.find(({ id }) => id === copy.id);
  if (choices) {
    choices.sectionLayouts = choices.sectionLayouts.filter(({ layoutId }) => kept.has(layoutId));
  }
  const { name, id, file: target, source } = copy;
  return { name, id, file: target, model, unsupported, source };
}
