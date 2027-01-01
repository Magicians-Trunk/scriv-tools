/**
 * What a project that copies a section in holds for each style and section type the section uses,
 * by name and look. One it has under the same name with the same look is its own. The copy adds one
 * that the project lacks, or has under that name with another look. For a clash, the added one
 * takes the name with a number in brackets, such as `Heading 3 (2)`, as an app names a copy. The
 * copied items use the added one. Scrivener carries a style or section type only to a project that
 * has one of the same name. This copy carries one that the project lacks, so the section compiles
 * the same.
 *
 * A style's look is its formatting in the stylesheet and what the compile format writes for it. A
 * section type's look is the layout the compile format gives it. A layout can title a section with
 * a hash for each level of the binder. Where the item moves to another level, the layout gets the
 * level the item had, fixed. So the compile writes its title as it was.
 */
import { readAssignment } from '../compile/compile-settings.ts';
import { findFormatFile, listFormats } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { usualFileType } from '../compile/file-type.ts';
import { lastUsedFormat } from '../compile/format-request.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from '../compile/scrformat-layouts.ts';
import type { DocumentText } from '../document/document.ts';
import { freeId, freeName, namedAs } from './copy-names.ts';
import { formattingOf } from './import-styles.ts';
import type { Project } from './project.ts';
import type { ProjectStyle } from './project-styles.ts';
import { atLevel, layoutOf } from './section-titles.ts';
import type { Layout } from './section-titles.ts';

/** A project, with the compile format it compiles with and the layout it gives each section type. */
export interface FormatSide {
  /** The project. */
  project: Project;
  /** The format its compile settings last used, or none for a project never compiled. */
  format?: FoundFormat;
  /**
   * The format and its file type, where the last used one is gone, for a read that would go by that
   * one. None where the format compiles to no type of Markdown.
   */
  request?: FormatRequest;
  /** The layout's ID for each section type's, in that format. */
  layouts: Map<string, string>;
}

/** A project's side of a copy: its last used format, and the layouts it gives in it. */
export async function formatSide(project: Project): Promise<FormatSide> {
  if (!project.compileSettings) {
    return { project, layouts: new Map() };
  }
  // A project whose last format is gone still takes the looks in one of its formats.
  const [left] = lastUsedFormat(project) === undefined ? await listFormats(project) : [];
  const format = left ?? (await findFormatFile(project));
  const { layouts } = readAssignment(project, format);
  const fileType = left && usualFileType(left.model, project.compileSettings.currentFileType);
  const request = fileType && { format: format.file, fileType };
  return { project, format, layouts, ...(request ? { request } : {}) };
}

/** Whether a value is a document read from RTF, which a look compares by its RTF as written. */
const isDocument = (held: unknown): held is DocumentText =>
  typeof held === 'object' && held !== null && 'paragraphs' in held && 'source' in held;

/** A part of a model as two looks compare: a document by its RTF as written, an object by key. */
function lookPart(_key: string, held: unknown): unknown {
  if (isDocument(held)) {
    return held.source;
  }
  if (typeof held !== 'object' || held === null || Array.isArray(held)) {
    return held;
  }
  return Object.fromEntries(
    Object.entries(held).toSorted(([one], [other]) => (one < other ? -1 : 1)),
  );
}

/** A model as two looks compare, whatever order its file wrote its parts in. */
export const lookOf = (value: unknown): string => JSON.stringify(value ?? null, lookPart);

/**
 * Stops a copy on something of the source's it can't carry to the target: what it is, such as
 * `the style "Note"`, and why. The copy names the item that uses it.
 */
export type Refuse = (what: string, why: string) => never;

/** The target's format, to change: none stops the copy. */
function ownFormat({ format }: FormatSide, what: string, refuse: Refuse): FoundFormat {
  if (!format) {
    refuse(what, 'the target has no compile format to carry it to');
  }
  return format;
}

/** Something a copy added to the target: its name there, and its name in the source. */
export interface Added {
  /** Its name in the target, numbered where the target has one of its own of that name. */
  name: string;
  /** Its name in the source. */
  from: string;
}

/** A format's entry for a style, by the style's name. */
const formatStyle = (side: FormatSide, name: string) =>
  side.format?.model.styles?.find((style) => style.name === name);

/** What a format writes for a style, by its name: its entry, without the ID it has there. */
function formatStyleLook(side: FormatSide, name: string): string {
  const entry = formatStyle(side, name);
  return lookOf(entry && { ...entry, id: undefined, name: undefined });
}

/** The MultiMarkdown meanings a format can give a style, by the setting that names it, in words. */
export const MEANINGS = [
  ['blockQuoteStyleId', 'block quote', 'blockQuoteStyle'],
  ['codeBlockStyleId', 'code block', 'codeBlockStyle'],
  ['codeSpanId', 'code span', 'codeSpanStyle'],
  ['captionStyleId', 'caption', 'captionStyle'],
  ['pageTitleStyleId', 'page title', undefined],
] as const;

/** The MultiMarkdown meanings a project's format gives a style, by the style's name. */
function meaningsOf(side: FormatSide, name: string): string[] {
  const id = formatStyle(side, name)?.id;
  const mmd = side.format?.model.mmd;
  return MEANINGS.flatMap(([setting, meaning]) =>
    id !== undefined && mmd?.[setting] === id ? [meaning] : [],
  );
}

/**
 * A style's look: its formatting in its stylesheet, and what its project's format writes for it.
 * A style whose next paragraph takes it again goes on in itself, whatever its name.
 */
function styleLook(side: FormatSide, style: ProjectStyle): string {
  const itself = style.next === style.id;
  const { next: _next, ...alone } = style;
  const formatting = formattingOf(itself ? alone : style, side.project.styles);
  return lookOf([formatting, itself, formatStyleLook(side, style.name)]);
}

/** A style whose MultiMarkdown meaning in the source's format the target's gives another style. */
export interface MeaningLost {
  /** The style's name in the target. */
  style: string;
  /** The meaning, such as "code span". */
  meaning: string;
}

/**
 * What names the target's style for each of the source's, by ID. It adds one where the target has
 * none of that name and look, with the format's entry for it. An ID the source's stylesheet does
 * not have stays as it is.
 *
 * @param source - The project the section comes from.
 * @param target - The project it goes into: its stylesheet, and its format's styles, changed.
 * @param changed - Gets each change to the target's format.
 * @param lost - Gets each style whose MultiMarkdown meaning in the source's format the target's
 *   format gives another. A format gives each meaning one style, so the copy can't carry it.
 */
export function styleMatcher(
  source: FormatSide,
  target: FormatSide,
  changed: () => void,
  lost: MeaningLost[],
  refuse: Refuse,
) {
  const added: Added[] = [];
  const theirs = source.project.styles;
  const ours = target.project.styles;
  const matched = new Map<string, string>();
  /** Tells `lost` of each meaning the source's format gives a style that the target's does not. */
  const meaningsKept = (was: string, now: string) => {
    for (const meaning of meaningsOf(source, was)) {
      if (!meaningsOf(target, now).includes(meaning)) {
        lost.push({ style: now, meaning });
      }
    }
  };
  const styleOf = (id: string): string => {
    const from = theirs.find((style) => style.id === id);
    if (!from) {
      return id;
    }
    const held = matched.get(id);
    if (held !== undefined) {
      return held;
    }
    const look = styleLook(source, from);
    const found = ours.find(
      (style) => namedAs(style.name, from.name) && styleLook(target, style) === look,
    );
    if (found) {
      matched.set(id, found.id);
      meaningsKept(from.name, found.name);
      return found.id;
    }
    // A name that the target's format writes otherwise for counts as taken, as a style's name does.
    const written = formatStyleLook(source, from.name);
    const taken = (name: string) =>
      ours.some((style) => style.name === name) ||
      (formatStyle(target, name) !== undefined && formatStyleLook(target, name) !== written);
    const { shortcut, next, ...made } = structuredClone(from);
    const free = shortcut !== undefined && !ours.some((other) => other.shortcut === shortcut);
    const style: ProjectStyle = {
      ...made,
      name: freeName(taken, from.name),
      id: freeId(ours, from.id),
      ...(free ? { shortcut } : {}),
    };
    const entry = formatStyle(source, from.name);
    if (entry && !formatStyle(target, style.name)) {
      const { model } = ownFormat(target, `the style "${from.name}"`, refuse);
      addFormatStyle(model, entry, style.name, changed);
    }
    ours.push(style);
    added.push({ name: style.name, from: from.name });
    matched.set(id, style.id);
    meaningsKept(from.name, style.name);
    if (next !== undefined) {
      style.next = styleOf(next);
    }
    return style.id;
  };
  return { styleOf, added };
}

/** Adds the source format's entry for a style to the target's format, under the style's name there. */
function addFormatStyle(
  model: Scrformat,
  entry: FormatStyleModel,
  name: string,
  changed: () => void,
) {
  const styles = (model.styles ??= []);
  styles.push({ ...structuredClone(entry), name, id: freeId(styles, entry.id) });
  changed();
}

/** The parts of a layout's formatting that hold a sample, whose style markers name format styles. */
const SAMPLES = [
  'title',
  'titlePrefix',
  'titleSuffix',
  'metadata',
  'synopsis',
  'notes',
  'text',
  'subtitles',
] as const;

/** A layout with the format styles of its samples, prefix and suffix named by `rename`, as another format holds them. */
function restyledLayout(
  layout: SectionLayoutModel,
  rename: (id: string) => string,
): SectionLayoutModel {
  const made = structuredClone(layout);
  for (const part of SAMPLES) {
    const sample = made.formatting?.[part];
    if (sample?.styleIds) {
      sample.styleIds = sample.styleIds.map(rename);
    }
  }
  for (const side of [made.prefix, made.suffix]) {
    if (side) {
      side.document.styleIds = side.document.styleIds.map(rename);
    }
  }
  return made;
}

/**
 * The name of a format style by its ID, in the format a layout with samples is in, which has its
 * styles, or none for one it lacks.
 */
const styleNameIn = (side: FormatSide) => (id: string) =>
  side.format!.model.styles!.find((style) => style.id === id)?.name;

/** A layout's look: everything it writes, with the format styles its samples name by their names. */
function layoutLook(side: FormatSide, layout: Layout): string {
  if (typeof layout !== 'object') {
    return lookOf(layout);
  }
  const named = styleNameIn(side);
  // A style the format lacks compares by its ID, which a person never sees.
  const restyled = restyledLayout(layout, (id) => named(id) ?? `missing ${id}`);
  const { id: _id, name: _name, ...look } = restyled;
  return lookOf(look);
}

/** What a copy added to the target for its section types. */
export interface TypesAdded {
  /** The section types added. */
  sectionTypes: Added[];
  /** The layouts added to the target's format. */
  layouts: Added[];
}

/**
 * Adds a source layout to the target's format, so its samples name the target's format styles.
 */
function addLayout(
  source: FormatSide,
  target: FormatSide,
  refuse: Refuse,
  added: TypesAdded,
  layout: SectionLayoutModel,
): string {
  const { model } = target.format!;
  const named = styleNameIn(source);
  const what = `the layout "${layout.name}"`;
  const made = restyledLayout(layout, (id) => {
    const name = named(id);
    if (name === undefined) {
      refuse(what, "it names a format style the source's compile format lacks");
    }
    const found = formatStyle(target, name);
    if (found) {
      return found.id;
    }
    return refuse(
      what,
      `it names the format style "${name}", which the target's compile format, "${model.name}", lacks`,
    );
  });
  const layouts = model.sectionLayouts;
  made.name = freeName((name) => layouts.some((held) => held.name === name), layout.name);
  made.id = freeId(layouts, layout.id);
  layouts.push(made);
  added.layouts.push({ name: made.name, from: layout.name });
  return made.id;
}

/**
 * What names the target's section type for each of the source's, by ID, at the levels the item is
 * at in each. It adds one where the target has none of that name and look, with its layout.
 *
 * @param source - The project the section comes from.
 * @param target - The project it goes into: its section types, its format's layouts and its
 *   choices for that format, changed.
 * @param changed - Gets each change to the target's format.
 * @returns What names the target's section type, and what it added.
 */
export function sectionTypeMatcher(
  source: FormatSide,
  target: FormatSide,
  changed: () => void,
  refuse: Refuse,
) {
  const added: TypesAdded = { sectionTypes: [], layouts: [] };
  const ours = target.project.sectionTypes.definitions;
  const matched = new Map<string, string>();
  const typeOf = (id: string | undefined, was: number, now: number): string | undefined => {
    const from = source.project.sectionTypes.definitions.find((type) => type.id === id);
    if (!from) {
      return undefined;
    }
    const layout = atLevel(layoutOf(source, from.id), was, now);
    const look = layoutLook(source, layout);
    const key = lookOf([from.id, look]);
    const before = matched.get(key);
    if (before !== undefined) {
      return before;
    }
    const found = ours.find(
      (type) =>
        namedAs(type.name, from.name) && layoutLook(target, layoutOf(target, type.id)) === look,
    );
    if (found) {
      matched.set(key, found.id);
      return found.id;
    }
    const type = {
      ...from,
      name: freeName((name) => ours.some((held) => held.name === name), from.name),
      id: freeId(ours, from.id),
    };
    ours.push(type);
    if (layout !== undefined) {
      giveLayout(type.id, layout, look, `the section type "${from.name}"`);
    }
    added.sectionTypes.push({ name: type.name, from: from.name });
    matched.set(key, type.id);
    return type.id;
  };
  /** Gives a section type added to the target the layout it had, and adds the layout if need be. */
  const giveLayout = (
    typeId: string,
    layout: Exclude<Layout, undefined>,
    look: string,
    what: string,
  ) => {
    const format = ownFormat(target, what, refuse);
    const layouts = format.model.sectionLayouts;
    const same = layouts.find((held) => layoutLook(target, held) === look);
    const layoutId =
      typeof layout === 'string'
        ? layout
        : (same?.id ?? addLayout(source, target, refuse, added, layout));
    const settings = target.project.compileSettings!;
    let choices = settings.formats.find(({ id }) => id === format.id);
    if (!choices) {
      choices = { id: format.id, sectionLayouts: [] };
      settings.formats.push(choices);
    }
    choices.sectionLayouts.push({ typeId, layoutId });
    target.layouts.set(typeId, layoutId);
    changed();
  };
  return { typeOf, added };
}
