import { addUnknownNames, holdsEvery } from './xml-codec-names.ts';
import type { KnownNames } from './xml-codec-names.ts';
import { elementShape, shapeOf } from './xml-shape.ts';
import type { ElementShape } from './xml-shape.ts';
import {
  children as childElements,
  text as elementText,
  withoutAttributes,
  XmlFormatError,
} from './xml.ts';
import type { XmlElement } from './xml.ts';

/**
 * An element to write: its name, its attributes in order, and its text or child elements. An
 * element with neither is empty, `<Name/>`.
 */
export interface XmlNode {
  /** The element's name, such as `BinderItem`. */
  name: string;
  /** Its attributes, each a name and its value, in the order the library writes them. */
  attributes: [string, string][];
  /** Its text, or its child elements and comments in order. Left out, the element is empty. */
  content?: string | (XmlNode | XmlComment)[];
  /** Whether the library writes the text as CDATA, as Scrivener writes RTF held in XML. */
  cdata?: boolean;
  /**
   * The element as the file that it comes from writes it, when a model keeps it unread. The library
   * writes this, so the element stays as it was, byte for byte.
   */
  source?: string;
}

/** A comment among an element's children, written `<!--comment-->`. */
export interface XmlComment {
  /** The comment's text, without the `<!--` and `-->` around it. */
  comment: string;
}

/**
 * What the read of a file found that its model does not read. First, what the library does not
 * know, which could change what the file means. Second, what is missing, which reads as its
 * default. Third, what the model keeps unread. A write back of the file loses the first, adds the
 * second and keeps the third.
 */
export interface Unread {
  /** What the library does not know, each said in words, such as `the Foo attribute of Bar`. */
  unknown: Set<string>;
  /** What is missing and reads as its default, each said in words. */
  missing: Set<string>;
  /** What the model keeps, to write back, but does not read, each said in words. */
  kept: Set<string>;
}

export const newUnread = (): Unread => ({
  unknown: new Set(),
  missing: new Set(),
  kept: new Set(),
});

/** Everything the read found that the model does not hold, in order. */
export const unreadList = ({ unknown, missing }: Unread): string[] => [...unknown, ...missing];

/** How the library writes a value in an attribute or as an element's text. */
export interface Value<T> {
  /** Reads the value at `place`, such as `the Foo attribute of Bar`, and adds to `unread` one it does not know. */
  read: (raw: string, unread: Unread, place: string) => T;
  write: (value: T) => string;
}

/** How an element holds one property of a model object: an attribute, the text or children. */
export interface Field<T> {
  /** The attribute and child element names the field reads. */
  attributes: string[];
  children: string[];
  /** The shapes of the child elements it reads. */
  shapes?: readonly ElementShape[] | undefined;
  /** Whether its child holds only text, so that the element around it keeps the child's attributes. */
  plain?: boolean | undefined;
  /** Whether it reads the element's own text. */
  readsText?: true;
  /** Whether it may read no value, and leave the property out. */
  optional?: boolean;
  /** Whether it reads child elements of any name. */
  anyChild?: boolean;
  /** Whether it reads a child whose codec comes from an element parsed in order. */
  ordered?: boolean;
  /** Whether it holds what the other fields, whose names `read` gets, do not. It goes last. */
  keepsRest?: boolean;
  /**
   * Reads the field from the element named `owner`, which is in the element named `within`, and adds
   * to `unread` what it cannot read.
   */
  read: (
    element: XmlElement,
    unread: Unread,
    owner: string,
    known: KnownNames,
    within?: string,
  ) => T;
  /**
   * The names of the children whose attributes the value keeps, for a field that holds what the other
   * fields do not read.
   */
  marked?: ((value: T) => string[]) | undefined;
  /**
   * Adds the value to the element that the library writes. `marked` has the names of the children
   * whose attributes the element keeps, which the element must hold for them.
   */
  write: (value: T, node: XmlNode, marked?: readonly string[]) => void;
}

/** How an element holds a model object, and how the library reads and writes it. */
export interface Codec<T> {
  name: string;
  /** Whether it reads from an element parsed in order, as it must to keep what it does not read. */
  ordered?: boolean;
  /** Whether the element holds only text. */
  plain?: boolean;
  /** What the element can hold. A codec that reads itself among its children leaves it out. */
  shape?: ElementShape | undefined;
  /** Reads the element in the one named `within`, and adds to `unread` each part it does not know. */
  read: (element: XmlElement, unread: Unread, within?: string) => T;
  write: (value: T) => XmlNode;
}

/** A field for each of the object's properties, in the order the element holds them. */
export type Fields<T> = { [K in keyof T]-?: Field<T[K]> };

export const string: Value<string> = { read: (raw) => raw, write: (value) => value };

export const integer: Value<number> = { read: Number, write: String };

/** `Yes` or `No`. Another value, such as `yes` or `1`, goes to `unread`, and reads as No. */
export const yesNo: Value<boolean> = {
  read: (raw, unread, place) => {
    if (raw !== 'Yes' && raw !== 'No') {
      unread.unknown.add(`the Yes or No value "${raw}" of ${place}`);
    }
    return raw === 'Yes';
  },
  write: (value) => (value ? 'Yes' : 'No'),
};

/** The most places of a decimal as Cocoa writes one. */
const DECIMAL_PLACES = 6;

/** A decimal as Cocoa writes one: at most six places, and at least one. */
export const decimal: Value<number> = {
  read: Number,
  write: (value) => value.toFixed(DECIMAL_PLACES).replace(/(?<=\.\d+?)0+$/u, ''),
};

/** Where an element's own text is: the element, and the one that it is in. */
const elementPlace = (name: string, within: string | undefined) =>
  within === undefined ? `the ${name} element` : `the ${name} element in ${within}`;

/** An attribute. One that is missing reads as `undefined`, and the write leaves it out. */
export function attribute<T>(name: string, value: Value<T>): Field<T> {
  return {
    attributes: [name],
    children: [],
    read: (parent, unread, owner) => {
      const raw = parent[name];
      if (typeof raw === 'string') {
        return value.read(raw, unread, `the ${name} attribute of ${owner}`);
      }
      unread.missing.add(`a missing ${name} attribute of ${owner}`);
      // Reads the default with no entry of its own, since the missing entry names it.
      return value.read('', newUnread(), name);
    },
    write: (written, node) => void node.attributes.push([name, value.write(written)]),
  };
}

export function optionalAttribute<T>(name: string, value: Value<T>): Field<T | undefined> {
  const required = attribute(name, value);
  return {
    ...required,
    optional: true,
    marked: undefined,
    read: (found, unread, owner, known) =>
      typeof found[name] === 'string' ? required.read(found, unread, owner, known) : undefined,
    write: (written, node) => written !== undefined && required.write(written, node),
  };
}

/**
 * How the library writes an element's text: as it is and escaped, as CDATA, or as CDATA unless it
 * is empty, when it writes `<Name></Name>`. Each element Scrivener writes has one way.
 */
export type TextForm = 'plain' | 'cdata' | 'cdataUnlessEmpty';

/** The element's own text: written `<Name></Name>` when it is empty and not CDATA. */
export function text<T>(value: Value<T>, form: TextForm | boolean = 'plain'): Field<T> {
  const mode = form === true ? 'cdata' : form === false ? 'plain' : form;
  return {
    attributes: [],
    children: [],
    readsText: true,
    read: (parent, unread, owner, _known, within) =>
      value.read(elementText(parent), unread, elementPlace(owner, within)),
    write: (written, node) => {
      node.content = value.write(written);
      if (mode === 'cdata' || (mode === 'cdataUnlessEmpty' && node.content !== '')) {
        node.cdata = true;
      }
    },
  };
}

/**
 * The element's own text, where Scrivener writes an element with none as empty, `<Name/>`, not
 * `<Name></Name>`. Each element Scrivener writes has one way or the other.
 */
export function closedWhenEmpty(value: Value<string>, cdata = false): Field<string> {
  return {
    attributes: [],
    children: [],
    readsText: true,
    read: (parent, unread, owner, _known, within) =>
      value.read(elementText(parent), unread, elementPlace(owner, within)),
    write: (written, node) => {
      if (written === '') {
        return;
      }
      node.content = value.write(written);
      if (cdata) {
        node.cdata = true;
      }
    },
  };
}

/** Adds a child element to the element that the library writes. */
export function addChild(node: XmlNode, written: XmlNode | XmlComment): void {
  if (!Array.isArray(node.content)) {
    node.content = [];
  }
  node.content.push(written);
}

/** Every child element the codec reads, in order. */
export function repeated<T>(codec: Codec<T>): Field<T[]> {
  return {
    attributes: [],
    children: [codec.name],
    shapes: [shapeOf(codec)],
    ordered: codec.ordered,
    read: (parent, unread, owner) =>
      childElements(parent, codec.name).map((found) => codec.read(found, unread, owner)),
    write: (values, node) => {
      for (const value of values) {
        addChild(node, codec.write(value));
      }
    },
  };
}

/** A child element the codec reads, or `undefined` when there is none. */
export function optionalChild<T>(codec: Codec<T>): Field<T | undefined> {
  return {
    attributes: [],
    children: [codec.name],
    shapes: [shapeOf(codec)],
    plain: codec.plain,
    ordered: codec.ordered,
    optional: true,
    read: (parent, unread, owner, known) => {
      const found = childElements(parent, codec.name);
      if (found.length > 1) {
        unread.unknown.add(`more than one ${codec.name} element in ${owner}`);
      }
      const [first] = found;
      // The element around it keeps the attributes of a child that holds only text.
      const keeps = codec.plain === true && known.keepsRest;
      return first && codec.read(keeps ? withoutAttributes(first) : first, unread, owner);
    },
    write: (value, node) => value !== undefined && addChild(node, codec.write(value)),
  };
}

export function child<T>(codec: Codec<T>): Field<T> {
  const optional = optionalChild(codec);
  return {
    ...optional,
    optional: false,
    read: (parent, unread, owner, known) => {
      const value = optional.read(parent, unread, owner, known);
      if (value !== undefined) {
        return value;
      }
      unread.missing.add(`a missing ${codec.name} element in ${owner}`);
      // Reads the defaults, and keeps only what they miss: an empty value is no value of the file.
      const inside = newUnread();
      const read = codec.read({}, inside, owner);
      inside.missing.forEach((missing) => unread.missing.add(missing));
      return read;
    },
  };
}

/** A field that the library reads and writes as another, with its value changed each way. */
export function mapField<T, U>(
  field: Field<T>,
  read: (value: T) => U,
  write: (value: U) => T,
): Field<U> {
  return {
    attributes: field.attributes,
    children: field.children,
    shapes: field.shapes,
    plain: field.plain,
    ordered: field.ordered,
    read: (parent, unread, owner, known, within) =>
      read(field.read(parent, unread, owner, known, within)),
    write: (value, node, marked) => field.write(write(value), node, marked),
  };
}

/** An element with only text, held as its value. It is CDATA where Scrivener writes CDATA. */
export function textElement<T>(name: string, value: Value<T>, cdata = false): Codec<T> {
  const codec = element<{ value: T }>(name, { value: text(value, cdata) });
  return {
    name,
    plain: true,
    shape: codec.shape,
    read: (found, unread, within) => codec.read(found, unread, within).value,
    write: (written) => codec.write({ value: written }),
  };
}

/** A child element that holds only text, or `undefined` when there is none. */
export function optionalTextChild<T>(
  name: string,
  value: Value<T>,
  cdata = false,
): Field<T | undefined> {
  return optionalChild(textElement(name, value, cdata));
}

export function textChild<T>(name: string, value: Value<T>, cdata = false): Field<T> {
  return child(textElement(name, value, cdata));
}

/** A child element that holds a list of elements, or `undefined` when there is no such element. */
export function optionalList<T>(name: string, codec: Codec<T>): Field<T[] | undefined> {
  return optionalChild(listElement(name, codec));
}

/** A child element that holds a list of elements. None at all reads as an empty list. */
export function list<T>(name: string, codec: Codec<T>): Field<T[]> {
  return mapField(
    optionalList(name, codec),
    (values) => values ?? [],
    (values) => (values.length > 0 ? values : undefined),
  );
}

/** An element that holds a list of elements, written even when the list is empty. */
export function listElement<T>(name: string, codec: Codec<T>): Codec<T[]> {
  const wrapper = element<{ items: T[] }>(name, { items: repeated(codec) });
  return {
    name,
    shape: wrapper.shape,
    read: (found, unread, within) => wrapper.read(found, unread, within).items,
    write: (items) => wrapper.write({ items }),
  };
}

/**
 * An element read into an object, a property from each field, and written back from one. The
 * fields' order is the order of the element's attributes and of its children. An attribute or
 * child the fields do not read goes to `unread`, so that the library can refuse to write what it
 * read: a write would drop what the model does not hold. With a field that keeps the rest,
 * such as `keptField`, that field holds them instead, and writes them back.
 */
export function element<T>(name: string, fields: Fields<T>): Codec<T> {
  const all: Field<unknown>[] = Object.values(fields);
  const attributes = new Set(all.flatMap((field) => field.attributes));
  const children = new Set(all.flatMap((field) => field.children));
  const anyChild = all.some((field) => field.anyChild);
  const keepsRest = all.some((field) => field.keepsRest === true);
  const plain = new Set(all.flatMap((field) => (field.plain ? field.children : [])));
  return {
    name,
    shape: elementShape(name, attributes, all),
    ...(keepsRest || all.some((field) => field.ordered) ? { ordered: true } : {}),
    read: (found, unread, within) => {
      if (!keepsRest) {
        addUnknownNames(found, name, { attributes, children, anyChild }, unread);
      }
      const value: Partial<T> = {};
      for (const key in fields) {
        const read = fields[key].read(
          found,
          unread,
          name,
          {
            attributes,
            children,
            plain,
            keepsRest,
          },
          within,
        );
        if (read !== undefined) {
          value[key] = read;
        }
      }
      if (!holdsEvery(value, fields)) {
        throw new XmlFormatError(`${name} has no value that it needs.`);
      }
      return value;
    },
    write: (value) => {
      const node: XmlNode = { name, attributes: [] };
      const marked: string[] = [];
      for (const key in fields) {
        marked.push(...(fields[key].marked?.(value[key]) ?? []));
      }
      // A field that holds the rest goes last, after every child the other fields write.
      for (const last of [false, true]) {
        for (const key in fields) {
          if (!!fields[key].keepsRest === last) {
            fields[key].write(value[key], node, marked);
          }
        }
      }
      return node;
    },
  };
}
