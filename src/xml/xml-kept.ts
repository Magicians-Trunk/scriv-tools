/**
 * What an element holds that its model does not read, which the model keeps, so that a write back
 * loses none of it: its other attributes, and its other children and comments where it held them.
 */
import { attributesOf, childNames, partsOf } from './xml.ts';
import type { XmlElement, XmlPart } from './xml.ts';
import type { Field, Unread, XmlComment, XmlNode } from './xml-codec.ts';

/** A child of an element as the reader read it: one its model reads, by name, or one kept as it is. */
export type KeptChild =
  | {
      /** The name of a child the model reads, which stands for where it was. */
      known: string;
      /** The attributes of a child that holds only text, which its model does not read. */
      attributes?: [string, string][];
    }
  | XmlNode
  | XmlComment;

/** An attribute of an element: one its model reads, by name, or one kept as it is. */
export type KeptAttribute =
  | {
      /** The name of an attribute the model reads, which stands for where it was. */
      known: string;
    }
  | [string, string];

/** What an element holds that its model does not read. */
export interface Kept {
  /**
   * Every attribute, in order: each one the model reads stands for where it was, and every other
   * one stays as it was.
   */
  attributes: KeptAttribute[];
  /**
   * Every child and comment, in order: each child the model reads stands for where it was, and
   * every other one stays as it was.
   */
  children: KeptChild[];
}

/** A model of an element that keeps what the element holds beyond what the model reads. */
export interface Keeps {
  /** What the element holds that its model does not read, kept as it was. */
  kept?: Kept;
}

/** What a model keeps, for another model to keep in its place, such as one that a change makes. */
export const keptOf = (held: Keeps | undefined): Keeps => (held?.kept ? { kept: held.kept } : {});

/** The text of each attribute and child that a model keeps and does not read, by its name. */
export function keptTexts(held: Keeps | undefined): ReadonlyMap<string, string> {
  const { attributes = [], children = [] } = held?.kept ?? {};
  return new Map([
    ...attributes.filter((each) => Array.isArray(each)),
    ...children.flatMap((child): [string, string][] =>
      'name' in child && typeof child.content === 'string' ? [[child.name, child.content]] : [],
    ),
  ]);
}

/** Whether text is more than the white space between elements. */
const isWords = (text: string) => text.trim() !== '';

/**
 * An element the model does not read, as the file writes it: its text, or its children and comments.
 * The library adds to `unread` text beside elements, which an element it writes cannot hold.
 */
function nodeOf(name: string, found: XmlElement, unread: Unread): XmlNode {
  const node: XmlNode = { name, attributes: attributesOf(found) };
  const texts: string[] = [];
  const held: (XmlNode | XmlComment)[] = [];
  for (const part of partsOf(found) ?? []) {
    if ('text' in part) {
      texts.push(part.text);
    } else {
      held.push('name' in part ? nodeOf(part.name, part.element, unread) : part);
    }
  }
  const text = texts.join('');
  if (held.length > 0) {
    if (isWords(text)) {
      unread.unknown.add(`text beside the elements of ${name}`);
    }
    node.content = held;
  } else if (text !== '') {
    node.content = text;
  }
  return node;
}

/** The children as the reader read them, and each that the model reads stands for where it was. */
function childrenOf(
  parts: XmlPart[],
  known: { children: Set<string>; plain: Set<string> },
  unread: Unread,
  owner: string,
) {
  return parts.flatMap((part): KeptChild[] => {
    if ('comment' in part) {
      return [part];
    }
    if ('text' in part) {
      if (isWords(part.text)) {
        unread.unknown.add(`text beside the elements of ${owner}`);
      }
      return [];
    }
    if (known.children.has(part.name)) {
      const attributes = known.plain.has(part.name) ? attributesOf(part.element) : [];
      return [{ known: part.name, ...(attributes.length > 0 ? { attributes } : {}) }];
    }
    const node = nodeOf(part.name, part.element, unread);
    return [part.source ? { ...node, source: part.source() } : node];
  });
}

/** Every attribute of an element, in order: each one but `kept` stands for where it was. */
function placed(found: XmlElement, kept: [string, string][]): KeptAttribute[] {
  const names = new Set(kept.map(([name]) => name));
  return attributesOf(found).map(([name, value]) =>
    names.has(name) ? [name, value] : { known: name },
  );
}

/** Whether a child stands for one that the model reads, with nothing kept of its own. */
const isRead = (child: KeptChild) => 'known' in child && child.attributes === undefined;

/**
 * What an element whose model reads its text holds beside that text, each of which goes to
 * `unread`: an element that the library writes with text holds no children or comments to lay
 * them among.
 */
function besideText(parts: XmlPart[], unread: Unread, owner: string) {
  for (const part of parts) {
    if ('comment' in part) {
      unread.unknown.add(`a comment in ${owner}`);
    } else if ('name' in part) {
      unread.unknown.add(`a ${part.name} element in ${owner}`);
    }
  }
}

/** Stands for something the model reads, where it was. */
interface Known {
  known: string;
}

/** Whether something held stands for something the model reads. */
const isKnown = (held: object): held is Known => 'known' in held;

/**
 * Each thing written, with the ones kept back where they were. Before each one written that the
 * reader read go the kept ones that came before it. After them all go the rest.
 */
function laid<Written extends object>(
  written: readonly Written[],
  nameOf: (each: Written) => string,
  held: readonly (Known | Written)[],
): Written[] {
  // Where each one the model reads was, by its name, in order.
  const places = new Map<string, number[]>();
  held.forEach((each, at) => {
    if (isKnown(each)) {
      places.set(each.known, [...(places.get(each.known) ?? []), at]);
    }
  });
  const out: Written[] = [];
  let next = 0;
  const flush = (to: number) => {
    for (const each of held.slice(next, to)) {
      if (!isKnown(each)) {
        out.push(each);
      }
    }
    next = Math.max(next, to);
  };
  const seen = new Map<string, number>();
  for (const each of written) {
    const name = nameOf(each);
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    const was = places.get(name)?.[count];
    if (was !== undefined) {
      flush(was + 1);
    }
    out.push(each);
  }
  flush(held.length);
  return out;
}

/** The name of a child written, or `''` for a comment. */
const childName = (child: XmlNode | XmlComment): string => ('name' in child ? child.name : '');

/** Each child written, with the attributes that the element around it keeps for it. */
function withAttributes(
  written: readonly (XmlNode | XmlComment)[],
  held: readonly KeptChild[],
): (XmlNode | XmlComment)[] {
  const kept = new Map<string, [string, string][]>();
  for (const child of held) {
    if ('known' in child && child.attributes) {
      kept.set(child.known, child.attributes);
    }
  }
  return written.map((child) =>
    'name' in child ? { ...child, attributes: kept.get(child.name) ?? child.attributes } : child,
  );
}

/**
 * A field that holds what the element holds that its other fields do not read, or `undefined` when
 * there is none. Read from an element parsed in order, it keeps every attribute, child and
 * comment as it was, and writes each back where it was. It adds each attribute and child to
 * `unread` as kept, not read. Read from one that was not, it cannot, so it adds each to `unread`
 * as unknown, as an element with no such field does. For an element whose model reads its
 * `text`, it keeps the attributes only. It adds a child or comment beside the text to `unread`,
 * since the library writes the element with text alone.
 */
export function keptField({ text = false }: { text?: boolean } = {}): Field<Kept | undefined> {
  return {
    attributes: [],
    children: [],
    optional: true,
    keepsRest: true,
    read: (found, unread, owner, known) => {
      const parts = partsOf(found);
      const attributes = attributesOf(found).filter(([name]) => !known.attributes.has(name));
      if (!parts) {
        for (const [name] of attributes) {
          unread.unknown.add(`the ${name} attribute of ${owner}`);
        }
        for (const name of childNames(found)) {
          if (!known.children.has(name)) {
            unread.unknown.add(`a ${name} element in ${owner}`);
          }
        }
        return undefined;
      }
      if (text) {
        besideText(parts, unread, owner);
      }
      const children = text ? [] : childrenOf(parts, known, unread, owner);
      for (const [name] of attributes) {
        unread.kept.add(`the ${name} attribute of ${owner}`);
      }
      for (const child of children) {
        if ('name' in child) {
          unread.kept.add(`a ${child.name} element in ${owner}`);
        } else if ('known' in child) {
          for (const [name] of child.attributes ?? []) {
            unread.kept.add(`the ${name} attribute of ${child.known}`);
          }
        }
      }
      if (attributes.length === 0 && children.every(isRead)) {
        return undefined;
      }
      return { attributes: attributes.length > 0 ? placed(found, attributes) : [], children };
    },
    marked: (value) =>
      (value?.children ?? []).flatMap((child) =>
        'known' in child && child.attributes ? [child.known] : [],
      ),
    write: (value, node) => {
      if (!value) {
        return;
      }
      node.attributes = laid(node.attributes, ([name]) => name, value.attributes);
      // An element whose model reads its text holds no children to lay the kept ones among.
      if (typeof node.content === 'string') {
        return;
      }
      const written = withAttributes(node.content ?? [], value.children);
      const content = laid(written, childName, value.children);
      if (content.length > 0) {
        node.content = content;
      }
    },
  };
}
