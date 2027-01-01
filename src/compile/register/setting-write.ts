/**
 * Writes a setting of Scrivener's compiler at the place where its register entry says the files hold
 * it, whether the library reads it or keeps it unread. The model goes to its XML, the setting goes
 * in, and the model reads the XML again, so the setting lands in the model's own field, or in what
 * the model keeps.
 */
import { compileXml } from '../compile-xml.ts';
import type { FoundFormat } from '../compile-format.ts';
import { EditError } from '../../edit/edit-pieces.ts';
import type { Project } from '../../project/project.ts';
import { scrformat } from '../scrformat.ts';
import { newUnread } from '../../xml/xml-codec.ts';
import type { Codec, Unread, XmlComment, XmlNode } from '../../xml/xml-codec.ts';
import { refuseForbidden } from '../../xml/xml-characters.ts';
import { writeXml } from '../../xml/xml-write.ts';
import { parseXml } from '../../xml/xml.ts';
import { settingOf } from './register.ts';
import type { SettingId } from './setting-id.ts';

/** The end of a register path that takes in all that its element holds. */
const ALL_INSIDE = '/**';

/** What splits a path's last element from its attribute. */
const ATTRIBUTE = '@';

/** The attribute that names an element among others of the same name, such as a `Layout`. */
const NAME_ATTRIBUTE = 'Name';

/** Where a setting goes in the files. */
export interface SettingLocation {
  /** The setting, by its register ID, such as `general-options/remove-trailing-whitespace`. */
  id: SettingId;
  /**
   * One of the paths of the setting's register entry, such as
   * `CompileSettings/ProjectSettings/Options/RemoveTrailingWhitespace`. A path under an entry's
   * path that ends in `/**` goes too, such as `CompileFormat/SectionLayouts/Layout/Formatting/Title`
   * under `CompileFormat/SectionLayouts/Layout/Formatting/**`.
   */
  at: string;
  /**
   * The element to take, by its `Name` attribute, for each element of the path that repeats, such
   * as `{ Layout: 'Chapter' }`. A path through one with no name given takes the first.
   */
  named?: Readonly<Record<string, string>>;
}

/** Whether the path is one of the paths the entry gives, or under one that takes in all inside. */
function entryHolds(paths: readonly string[], at: string): boolean {
  return paths.some((each) =>
    each.endsWith(ALL_INSIDE)
      ? at.startsWith(`${each.slice(0, -ALL_INSIDE.length)}/`)
      : each === at,
  );
}

/** The child elements of a node: none for one that holds text or nothing. */
const elementsOf = (node: XmlNode): XmlNode[] =>
  Array.isArray(node.content)
    ? node.content.filter((child): child is XmlNode => 'name' in child)
    : [];

/** The node's child elements and comments, which the node takes to hold from now on. */
function partsHeld(node: XmlNode): (XmlNode | XmlComment)[] {
  if (!Array.isArray(node.content)) {
    node.content = [];
  }
  return node.content;
}

/** The value of one of a node's attributes. */
const attributeOf = (node: XmlNode, name: string) =>
  node.attributes.find(([each]) => each === name)?.[1];

/**
 * The child of `parent` with this name, the one that `named` names where it names one. It adds the
 * child at the end when there is none, with its name where `named` gives it.
 */
function childFor(parent: XmlNode, name: string, named: SettingLocation['named']): XmlNode {
  const wanted = named?.[name];
  const found = elementsOf(parent).find(
    (each) =>
      each.name === name && (wanted === undefined || attributeOf(each, NAME_ATTRIBUTE) === wanted),
  );
  if (found) {
    return found;
  }
  if (wanted !== undefined) {
    throw new EditError(`There is no ${name} named "${wanted}".`);
  }
  const added: XmlNode = { name, attributes: [] };
  partsHeld(parent).push(added);
  return added;
}

/** Sets an attribute's value, in its place where the node has it, or last. */
function setAttribute(node: XmlNode, name: string, value: string) {
  const held = node.attributes.find(([each]) => each === name);
  if (held) {
    held[1] = value;
  } else {
    node.attributes.push([name, value]);
  }
}

/**
 * Sets a setting in a file's XML at a path that names the root first. The element at the end of the
 * path takes the value as its text, or its attribute does, after an `@`. Elements on the way that
 * are not there come last in their parent.
 */
function setInNode(root: XmlNode, place: SettingLocation, value: string) {
  const mark = place.at.indexOf(ATTRIBUTE);
  const elements = mark === -1 ? place.at : place.at.slice(0, mark);
  const attribute = mark === -1 ? undefined : place.at.slice(mark + 1);
  const [, ...names] = elements.split('/');
  let node = root;
  for (const name of names) {
    // A kept element writes its source as it was: one that changes writes what it holds now.
    delete node.source;
    node = childFor(node, name, place.named);
  }
  delete node.source;
  if (attribute === undefined) {
    node.content = value;
  } else {
    setAttribute(node, attribute, value);
  }
}

/**
 * A model with a setting set, read again from its XML, as the codec reads the file.
 *
 * @param codec - The codec of the file that holds the setting.
 * @param model - The file's model. It stays as it is.
 * @param place - Where the setting goes.
 * @param value - The setting's value, as the file writes it, such as `Yes`.
 * @returns The model with the setting, and what its read did not read.
 * @throws EditError When the register gives the setting no such path, or the path goes through no
 *   element of the name that `place` gives.
 */
export function withSetting<T>(
  codec: Codec<T>,
  model: T,
  place: SettingLocation,
  value: string,
): { model: T; unread: Unread } {
  const { at = [], unread: unreadPaths = [], name } = settingOf(place.id);
  if (!place.at.startsWith(`${codec.name}/`) || !entryHolds([...at, ...unreadPaths], place.at)) {
    throw new EditError(`"${name}" is not at ${place.at} in the ${codec.name} file.`);
  }
  refuseForbidden(value, name);
  const node = structuredClone(codec.write(model));
  setInNode(node, place, value);
  const unread = newUnread();
  const read = codec.read(parseXml(writeXml(node), codec.name, codec.ordered)!, unread);
  return { model: read, unread };
}

/**
 * What the file held unread before, with what the read of the changed model found. A write still
 * refuses what the file held that the library does not know, or what it was missing.
 */
const unreadAfter = (before: Unread, after: Unread): Unread => ({
  ...after,
  unknown: new Set([...before.unknown, ...after.unknown]),
  missing: new Set([...before.missing, ...after.missing]),
});

/**
 * Sets a setting of a compile format, in its `.scrformat`. A save of the project with the format in
 * its `formats` writes it.
 *
 * @param found - The format. Its model and what its file held unread change.
 * @param place - Where the setting goes: a path that starts with `CompileFormat`.
 * @param value - The setting's value, as the file writes it.
 * @throws EditError When the register gives the setting no such path, or the path goes through no
 *   element of the name that `place` gives.
 */
export function setFormatSetting(found: FoundFormat, place: SettingLocation, value: string): void {
  const { model, unread } = withSetting(scrformat, found.model, place, value);
  found.model = model;
  found.unsupported = unreadAfter(found.unsupported, unread);
}

/**
 * Sets a setting of the project's compile settings, in its `compile.xml`. A save of the project
 * writes it.
 *
 * @param project - The project, with its compile settings. They change.
 * @param place - Where the setting goes: a path that starts with `CompileSettings`.
 * @param value - The setting's value, as the file writes it.
 * @throws EditError When the project has no compile settings, when the register gives the setting
 *   no such path, or when the path goes through no element of the name that `place` gives.
 */
export function setCompileSetting(project: Project, place: SettingLocation, value: string): void {
  if (!project.compileSettings) {
    throw new EditError('The project has no compile settings.');
  }
  const { model, unread } = withSetting(compileXml, project.compileSettings, place, value);
  project.compileSettings = model;
  project.unsupported.compileSettings = unreadAfter(project.unsupported.compileSettings, unread);
}
