/**
 * A format's design by name: its layouts, styles and metadata keys found and changed as a command
 * or a script names them, with no id in hand. Each change goes to `setFormatDesign`.
 */
import { z } from 'zod';
import { metadataWithKey } from './compile-choices.ts';
import { AS_IS_LAYOUT, AS_IS_NAME } from './compile-settings.ts';
import { changeFormatChoices, readFormatChoices, setFormatChoices } from './format-choices.ts';
import { MULTIMARKDOWN, usualFileType } from './file-type.ts';
import type { StyleType } from '../project/project-styles.ts';
import type { FoundFormat } from './compile-format.ts';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign, LayoutDesign, StyleDesign } from './format-design.ts';
import { duplicateLayoutDesign, newLayoutDesign } from './new-layout-design.ts';
import type { IdSource } from '../project/project-ids.ts';
import { addFormatStyle } from './format-manage.ts';
import type { Project } from '../project/project.ts';

interface Named {
  id: string;
  name: string;
}

/** The one of a list with a name. With none, it stops and says what there is. */
export function named<Held extends Named>(list: Held[], name: string, what: string): Held {
  const found = list.find((each) => each.name === name);
  if (found) {
    return found;
  }
  const names = list.map((each) => each.name).join(', ');
  throw new NotFoundError(what, `There is no ${what} called "${name}". There are: ${names}`);
}

/** Stops on a name a list already has, since a search finds a layout or style by its name. */
export function refuseTaken(list: Named[], name: string, what: string): void {
  if (list.some((each) => each.name === name)) {
    throw new EditError(`There is already a ${what} called "${name}".`);
  }
}

/** A list with one of its own changed, or a new one added last. */
const withOne = <Held extends Named>(list: Held[], one: Held): Held[] =>
  list.some(({ id }) => id === one.id)
    ? list.map((each) => (each.id === one.id ? one : each))
    : [...list, one];

const without = <Held extends Named>(list: Held[], { id }: Named): Held[] =>
  list.filter((each) => each.id !== id);

/** A format's layout, by name. */
export const layoutNamed = ({ layouts }: FormatDesign, name: string): LayoutDesign =>
  named(layouts, name, 'layout');

/** A format's style, by name. */
export const styleNamed = ({ styles }: FormatDesign, name: string): StyleDesign =>
  named(styles, name, 'style');

/** The layouts that a format can give a section type: its own, then As-Is, which each format has. */
const layoutsToGive = ({ layouts }: FormatDesign): Named[] => [
  ...layouts,
  { id: AS_IS_LAYOUT, name: AS_IS_NAME },
];

/** The name of the layout a format gives each of the project's section types, by the type's name. */
export function sectionTypeLayouts(
  project: Project,
  found: FoundFormat,
): Record<string, string | undefined> {
  const { layouts } = readFormatChoices(project, found);
  const given = layoutsToGive(readFormatDesign(found));
  const layoutOf = (type: string) => given.find(({ id }) => id === layouts[type])?.name;
  return Object.fromEntries(
    project.sectionTypes.definitions.map((type) => [type.name, layoutOf(type.id)]),
  );
}

/**
 * Gives a section type a layout of a format or As-Is, both by name, and makes the format the one last used for
 * the file type that it compiles to. Where nothing chooses among several types, it is last used for none.
 */
export function assignLayout(
  project: Project,
  found: FoundFormat,
  typeName: string,
  layoutName: string,
): void {
  const type = named(project.sectionTypes.definitions, typeName, 'section type');
  const chosen = named(layoutsToGive(readFormatDesign(found)), layoutName, 'layout');
  const { layouts } = readFormatChoices(project, found);
  const changed = { layouts: { ...layouts, [type.id]: chosen.id } };
  const fileType = usualFileType(found.model, project.compileSettings?.currentFileType);
  if (fileType === undefined) {
    changeFormatChoices(project, found, changed, MULTIMARKDOWN);
  } else {
    setFormatChoices(project, found, changed, fileType);
  }
}

/**
 * The format's metadata with a key set, or without the key when the change gives it no value. The
 * project's metadata keeps its place among the keys that stay.
 */
export function withMetadataKey(
  { metadata, projectMetadataAt: at }: FormatDesign,
  key: string,
  value: string | undefined,
): Partial<FormatDesign> {
  const held = metadata.findIndex((entry) => entry.key === key);
  const before = value === undefined && at !== undefined && held >= 0 && held < at;
  return {
    metadata: metadataWithKey(metadata, key, value),
    ...(before ? { projectMetadataAt: at - 1 } : {}),
  };
}

/** Where the project's metadata goes in a format told to include it or not: first, if new. */
export const withProjectMetadata = (
  design: FormatDesign,
  include: boolean,
): Partial<FormatDesign> => ({
  projectMetadataAt: include ? (design.projectMetadataAt ?? 0) : undefined,
});

/**
 * The schema of how the layout that a change goes to comes about, when it is not simply one the
 * format has.
 */
export const layoutStartSchema = z.object({
  /** Make a new layout of the name. */
  add: z.boolean().optional(),
  /** Change a copy of the layout, under this name. */
  copy: z.string().optional(),
  /** The name the layout goes by from now on. */
  name: z.string().optional(),
});

/** How the layout that a change goes to comes about. See `layoutStartSchema`. */
export type LayoutStart = z.infer<typeof layoutStartSchema>;

/**
 * The layout to change, by name: one the format has, a new one, or a copy of either under another
 * name, with a new name when the change gives one. A name the format already has stops. A new
 * layout and a copy take their IDs from `ids`, or random ones.
 */
export function layoutToChange(
  design: FormatDesign,
  name: string,
  { add, copy, name: rename }: LayoutStart = {},
  ids?: IdSource,
): LayoutDesign {
  if (add) {
    refuseTaken(design.layouts, name, 'layout');
  }
  const first = add ? newLayoutDesign(name, ids) : layoutNamed(design, name);
  if (copy !== undefined) {
    refuseTaken(design.layouts, copy, 'layout');
  }
  const held = copy === undefined ? first : { ...duplicateLayoutDesign(first, ids), name: copy };
  if (rename === undefined || rename === held.name) {
    return held;
  }
  refuseTaken(design.layouts, rename, 'layout');
  return { ...held, name: rename };
}

/** A design's layouts with one of them changed, or a new one added last. */
export const withLayout = ({ layouts }: FormatDesign, layout: LayoutDesign) => ({
  layouts: withOne(layouts, layout),
});

/** A design's layouts without the one of a name. */
export const withoutLayout = (design: FormatDesign, name: string) => ({
  layouts: without(design.layouts, layoutNamed(design, name)),
});

/** Adds a style of a new name to a format, and to the project if it is new there too. */
export function addNamedStyle(
  project: Project,
  found: FoundFormat,
  name: string,
  type: StyleType,
): void {
  refuseTaken(readFormatDesign(found).styles, name, 'style');
  addFormatStyle(project, found, name, type);
}

/** A design's styles with one of them changed. */
export const withStyle = ({ styles }: FormatDesign, style: StyleDesign) => ({
  styles: withOne(styles, style),
});

/** A design's styles without the one of a name. */
export const withoutStyle = (design: FormatDesign, name: string) => ({
  styles: without(design.styles, styleNamed(design, name)),
});
