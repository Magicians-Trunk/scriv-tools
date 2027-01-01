/**
 * What surrounds a format's design: the styles it adds, the formats it makes, copies and deletes,
 * and the section types the project gives them. These change the project, and `saveProject`
 * writes it.
 */
import { fitCodeBlocks } from './code-blocks-setting.ts';
import { listFormats } from './compile-format.ts';
import type { CompileXml } from './compile-xml.ts';
import {
  compilesTo,
  FILE_TYPES,
  fileTypesOf,
  listedTypes,
  MULTIMARKDOWN,
  usualFileType,
} from './file-type.ts';
import type { FoundFormat } from './compile-format.ts';
import { plainDocument } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { idsOf } from '../project/project-ids.ts';
import { readFormatDesign } from './format-design.ts';
import { setDesign } from './format-edit.ts';
import { newStyleDesign } from './new-layout-design.ts';
import { refuseFormatName } from './format-naming.ts';
import { newFormatModel } from './new-format-model.ts';
import { scrformat, writeScrformat } from './scrformat.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { SAMPLE_TEXT } from '../project/project-styles.ts';
import type { ProjectStyle, StyleType } from '../project/project-styles.ts';
import type { SectionTypes } from '../project/scrivx.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';

/** The type of a new style for code blocks: its paragraphs and its characters. */
export const CODE_BLOCK_TYPE = 'Para+Char';

/**
 * A style for the project, plain until Scrivener gives it a look. Its sample holds one paragraph,
 * as each of Scrivener's does, since Scrivener makes a style from formatted text. So a format style
 * copied from it can take paragraph spacing.
 */
export function addProjectStyle(project: Project, name: string, type: StyleType): ProjectStyle {
  if (project.styles.some((style) => style.name === name)) {
    throw new EditError(`The project already has a style "${name}".`);
  }
  const id = idsOf(project)(`style ${name}`);
  const style = { name, id, type, format: plainDocument(SAMPLE_TEXT) };
  project.styles.push(style);
  return style;
}

/** What Scrivener's sample of a heading holds, with the level it says the style is. */
const headingSample = (level: number) => `<$Scr_H::${level}>${SAMPLE_TEXT}<!$Scr_H::${level}>`;

/** The style a role names, added to the project: it has a heading's level if it is a heading. */
function addRoleStyle(project: Project, name: string, roles: StyleRoles): void {
  const depth = Object.keys(roles.headings).find((level) => roles.headings[+level] === name);
  if (name === roles.codeSpan) {
    addProjectStyle(project, name, 'Char');
  } else if (name === roles.code) {
    addProjectStyle(project, name, CODE_BLOCK_TYPE);
  } else if (depth === undefined) {
    addProjectStyle(project, name, 'Para');
  } else {
    addProjectStyle(project, name, 'Para+Char').format = plainDocument(headingSample(+depth));
  }
}

/** Adds to the stylesheet any of these names that a role means and the project does not have. */
export function addMissingStyles(project: Project, names: string[], roles: StyleRoles): void {
  const wanted = new Set([
    ...Object.values(roles.headings),
    roles.quote,
    roles.code,
    roles.codeSpan,
  ]);
  for (const name of new Set(names)) {
    const held = project.styles.some((style) => style.name === name);
    if (!held && wanted.has(name)) {
      addRoleStyle(project, name, roles);
    }
  }
}

/**
 * Gives a style the digit of its shortcut, and takes it from any style that has it, since a digit
 * means one style. An empty digit leaves the style with none: no attribute, as a style Scrivener
 * never gave one has.
 */
export function setStyleShortcut(project: Project, name: string, digit: string): void {
  for (const style of project.styles) {
    if (style.name === name && digit !== '') {
      style.shortcut = digit;
    } else if (style.name === name || (digit !== '' && style.shortcut === digit)) {
      delete style.shortcut;
    }
  }
}

/** Gives a style its highlight box, or none: no attribute, as a style that never had one has. */
export function setStyleBox(project: Project, name: string, box: number[] | undefined): void {
  const style = project.styles.find((each) => each.name === name)!;
  if (box) {
    style.box = box;
  } else {
    delete style.box;
  }
}

/** Adds a style to a format, and to the project if it is new there too. */
export function addFormatStyle(
  project: Project,
  found: FoundFormat,
  name: string,
  type: StyleType,
): void {
  if (!project.styles.some((style) => style.name === name)) {
    addProjectStyle(project, name, type);
  }
  const { styles } = readFormatDesign(found);
  setDesign(project, found, { styles: [...styles, newStyleDesign(name, type, idsOf(project))] });
}

/**
 * A new format in the project under a name, as Scrivener's New Format makes one. It starts from a
 * clean slate: its stock eight layouts, with no section type given any of them. It becomes the one
 * last used. Only a save writes it.
 */
export async function newFormat(project: Project, name: string): Promise<FoundFormat> {
  const file = refuseFormatName(project, name, await listFormats(project));

  const id = idsOf(project)(`format ${name}`);
  const source = writeScrformat(newFormatModel(name, id));
  const unsupported = newUnread();
  const model = scrformat.read(parseXml(source, scrformat.name, scrformat.ordered)!, unsupported);
  const settings = project.compileSettings;
  if (settings) {
    settings.lastUsedFormats[MULTIMARKDOWN] = id;
  }
  return { name, id, file, model, unsupported, source };
}

/**
 * A copy of a format in the project under a new name, which goes by the same choices and becomes
 * the one last used for the file type that it compiles to. It has a style for each of the project's styles for code in a language, as
 * import gives the formats it has. `roles` say which style is for code blocks. A copy whose code
 * blocks style has a code fence has the format's code blocks setting off. `onWarning` hears when the
 * copy takes that setting off, why its code blocks take no language when it lacks a language's style,
 * and when nothing chooses among its file types, or it has none of Markdown, so that it is last used for none. Only a save writes
 * it.
 */
export async function duplicateFormat(
  project: Project,
  found: FoundFormat,
  name: string,
  roles: StyleRoles = styleRoles(project),
  onWarning?: (warning: string) => void,
): Promise<FoundFormat> {
  const file = refuseFormatName(project, name, await listFormats(project));
  const id = idsOf(project)(`format ${name}`);
  const settings = project.compileSettings;
  const choices = settings?.formats.find((held) => held.id === found.id);
  if (choices) {
    settings!.formats.push({ ...structuredClone(choices), id });
  }
  const type = usualFileType(found.model, settings?.currentFileType);
  if (settings && type !== undefined) {
    settings.lastUsedFormats[type] = id;
    if (type !== MULTIMARKDOWN) {
      settings.currentFileType = type;
    }
  } else if (settings) {
    const types = fileTypesOf(found.model);
    onWarning?.(
      `The copy "${name}" is not the format that the project compiles with, since ${types.length === 0 ? 'it compiles to no Markdown file type.' : `nothing says which of its file types to compile for: ${listedTypes(types)}. To make it that, run \`scriv-tools format use\` with --file-type.`}`,
    );
  }
  found.model.name = name;
  found.model.id = id;
  const { model, unsupported, source } = found;
  const copy: FoundFormat = { name, id, file, model, unsupported, source };
  fitCodeBlocks(project, copy, roles, onWarning);
  return copy;
}

/**
 * Takes a format out of the project: its choices go, and for each file type that it was last used for,
 * the next format left that compiles to the type becomes the one last used. Where none does, the
 * project's current type becomes one that it still has a last format for, and a format left that
 * compiles to Markdown becomes the last one where it has none. `saveProject` removes the file, given the
 * format in `removedFormats`.
 */
export async function deleteFormat(project: Project, found: FoundFormat): Promise<void> {
  const others = (await listFormats(project)).filter(({ id }) => id !== found.id);
  if (others.length === 0) {
    throw new EditError('A project needs a format to compile with.');
  }
  const settings = project.compileSettings;
  if (!settings) {
    return;
  }
  settings.formats = settings.formats.filter(({ id }) => id !== found.id);
  let isGone = false;
  for (const type of FILE_TYPES) {
    if (settings.lastUsedFormats[type] !== found.id) {
      continue;
    }
    const next = others.find(({ model }) => compilesTo(model, type));
    if (next) {
      settings.lastUsedFormats[type] = next.id;
    } else {
      delete settings.lastUsedFormats[type];
      isGone = true;
    }
  }
  if (isGone) {
    settleFileType(settings, others);
  }
}

/** Gives compile settings a current file type that they have a last format for, of the formats left. */
function settleFileType(settings: CompileXml, formats: readonly FoundFormat[]): void {
  const { lastUsedFormats, currentFileType } = settings;
  if (lastUsedFormats[currentFileType] !== undefined) {
    return;
  }
  const kept = FILE_TYPES.find((type) => lastUsedFormats[type] !== undefined);
  if (kept !== undefined) {
    settings.currentFileType = kept;
    return;
  }
  const next = formats.find(({ model }) => fileTypesOf(model).length > 0);
  if (next !== undefined) {
    const [first] = fileTypesOf(next.model);
    const type = usualFileType(next.model, currentFileType) ?? first!;
    settings.currentFileType = type;
    lastUsedFormats[type] = next.id;
  }
}

/** The section types and how the binder's structure picks them. */
export type SectionTypesDesign = SectionTypes;

/**
 * Takes the types that the change removes off the items that have them by hand, for themselves or
 * for their subdocuments. Those items go by the binder's structure again, as Scrivener has them
 * do.
 */
function clearGoneTypes(project: Project, gone: ReadonlySet<string>) {
  for (const { metadata } of flatten(project.binder)) {
    const chosen = metadata?.sectionType;
    if (!chosen) {
      continue;
    }
    if (gone.has(chosen.id)) {
      chosen.id = '';
    }
    if (chosen.childDefault !== undefined && gone.has(chosen.childDefault)) {
      delete chosen.childDefault;
    }
  }
}

/** Counts one more user of each of these types, once however often it names one. */
function counted(counts: Record<string, number>, ids: (string | undefined)[]) {
  for (const id of new Set(ids)) {
    if (id) {
      counts[id] = (counts[id] ?? 0) + 1;
    }
  }
}

/** How many items and formats use each section type, by its ID. */
export interface SectionTypeUses {
  /** How many items have each type by hand, for themselves or for their subdocuments. */
  items: Record<string, number>;
  /** How many formats' choices give each type a layout. */
  formats: Record<string, number>;
}

/**
 * How many items and formats would lose each section type if it went.
 *
 * @param project - The project, or anything with its binder and compile settings.
 * @returns The counts. A type that nothing uses is not in them.
 */
export function sectionTypeUses({
  binder,
  compileSettings,
}: Pick<Project, 'binder' | 'compileSettings'>): SectionTypeUses {
  const uses: SectionTypeUses = { items: {}, formats: {} };
  for (const { metadata } of flatten(binder)) {
    counted(uses.items, [metadata?.sectionType?.id, metadata?.sectionType?.childDefault]);
  }
  for (const { sectionLayouts } of compileSettings?.formats ?? []) {
    counted(
      uses.formats,
      sectionLayouts.map(({ typeId }) => typeId),
    );
  }
  return uses;
}

/**
 * A kind's level rows once some types go. A row whose type goes keeps its place, so no level moves,
 * and takes the first type left, as Scrivener's own window gives it. With no type left, it goes.
 * Each other row stays as it is, also one whose type the project does not list.
 *
 * @param rows - The kind's rows, by type ID, from the root down.
 * @param kept - The IDs of the types that stay, in their order.
 * @param gone - The IDs of the types that go.
 * @returns The rows, none with a type that goes.
 */
export const keptLevels = (
  rows: string[],
  [first]: string[],
  gone: ReadonlySet<string>,
): string[] =>
  rows.flatMap((id) => {
    if (!gone.has(id)) {
      return [id];
    }
    return first === undefined ? [] : [first];
  });

/**
 * Changes the section types, and which the binder's structure gives each level. A type that the
 * change takes off the list goes from the formats' choices, and from the items that had it by hand.
 * Those items go by the structure again. A level row that went by it keeps its place, with the type
 * {@link keptLevels} gives it. A type that the project did not list before stays wherever the
 * project names it. The last level of a kind stays, as Scrivener keeps it: a kind with a type left
 * to go by can never have no levels.
 */
export function setSectionTypes(project: Project, design: SectionTypesDesign): void {
  const kept = design.definitions.map(({ id }) => id);
  for (const [kind, rows] of Object.entries(project.sectionTypes.levels)) {
    if (rows.length > 0 && kept.length > 0 && Reflect.get(design.levels, kind).length === 0) {
      throw new EditError('The last level of a kind stays.');
    }
  }
  const keeps = new Set(kept);
  const gone = new Set(
    project.sectionTypes.definitions.map(({ id }) => id).filter((id) => !keeps.has(id)),
  );
  clearGoneTypes(project, gone);
  const { folders, containers, files } = design.levels;
  project.sectionTypes = {
    definitions: design.definitions,
    levels: {
      folders: keptLevels(folders, kept, gone),
      containers: keptLevels(containers, kept, gone),
      files: keptLevels(files, kept, gone),
    },
  };
  for (const format of project.compileSettings?.formats ?? []) {
    format.sectionLayouts = format.sectionLayouts.filter(({ typeId }) => !gone.has(typeId));
  }
}
