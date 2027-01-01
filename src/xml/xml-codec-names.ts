/**
 * What the fields of an element's codec read: the names, what an element holds besides them, and
 * whether a read found each value that the fields need.
 */
import type { Fields, Unread } from './xml-codec.ts';
import { attributeNames, childNames } from './xml.ts';
import type { XmlElement } from './xml.ts';

/** The attribute and child element names an element's fields read. */
export interface KnownNames {
  attributes: Set<string>;
  children: Set<string>;
  /** The children that hold only text. */
  plain: Set<string>;
  /** Whether a field keeps what the other fields do not read. */
  keepsRest: boolean;
}

/** The attributes and children that the fields of an element read. */
interface ReadNames {
  attributes: ReadonlySet<string>;
  children: ReadonlySet<string>;
  /** Whether a field reads children of any name. */
  anyChild: boolean;
}

/**
 * Adds to `unread` each attribute and child of an element that its fields do not read.
 *
 * @param found - The element.
 * @param name - Its name, which each entry gives.
 * @param read - What its fields read.
 * @param unread - Takes each one.
 */
export function addUnknownNames(
  found: XmlElement,
  name: string,
  { attributes, children, anyChild }: ReadNames,
  unread: Unread,
): void {
  for (const known of attributeNames(found)) {
    if (!attributes.has(known)) {
      unread.unknown.add(`the ${known} attribute of ${name}`);
    }
  }
  for (const known of anyChild ? [] : childNames(found)) {
    if (!children.has(known)) {
      unread.unknown.add(`a ${known} element in ${name}`);
    }
  }
}

/** Whether the object has a value for every field that is not optional. */
export function holdsEvery<T>(value: Partial<T>, fields: Fields<T>): value is T {
  for (const key in fields) {
    if (!fields[key].optional && value[key] === undefined) {
      return false;
    }
  }
  return true;
}
