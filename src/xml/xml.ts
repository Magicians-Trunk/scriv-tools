import type { FileReads } from '../project/file-reads.ts';
import { utf8Text } from '../project/files.ts';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { Unread } from './xml-codec.ts';
import { xmlSpans } from './xml-spans.ts';
import type { XmlSpan } from './xml-spans.ts';

/** The key of what an element parsed in order holds, in order. */
export const PARTS = Symbol('parts');

/**
 * A parsed XML element. Every child element is an array, attributes are strings, and the text
 * (including CDATA) is `#text`, untrimmed, because Scrivener's prefixes keep their whitespace.
 */
export interface XmlElement {
  [name: string]: XmlElement[] | string | undefined;
  '#text'?: string;
  /** What the element holds, in order, when the parser read it in order. */
  [PARTS]?: XmlPart[];
}

/** The key the parser gives an element's text. */
const TEXT_NODE = '#text';

/** One of the things an element holds, in the order the file holds them. */
export type XmlPart =
  | {
      name: string;
      element: XmlElement;
      /** Gives the element as the file writes it, from its open tag to its close tag. */
      source?: () => string;
    }
  | { comment: string }
  | { text: string };

/**
 * The most elements that a file nests, one in another. Each item under an item of the binder takes two.
 * The parser's own limit of 100 stops a binder of 50 levels.
 */
export const MOST_NESTED = 1000;

/** What the parser says of a file that nests more elements than its limit. */
const TOO_NESTED = 'Maximum nested tags exceeded';

const options = {
  maxNestedTags: MOST_NESTED,
  ignoreAttributes: false,
  attributeNamePrefix: '',
  alwaysCreateTextNode: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
  // Without it, the parser leaves a numeric character reference, such as `&#233;`, as written.
  htmlEntities: true,
} as const;

const parser = new XMLParser({
  ...options,
  isArray: (_name, _path, _leaf, isAttribute) => !isAttribute,
});

/** The parser that keeps the order of what each element holds, and its comments. */
const orderedParser = new XMLParser({
  ...options,
  preserveOrder: true,
  commentPropName: '#comment',
});

/**
 * The parser's node when it keeps order: one key names the tag and holds what it holds, or the
 * text, and `:@` holds its attributes.
 */
interface Ordered {
  [tag: string]: Ordered[] | string | Record<string, string> | undefined;
  ':@'?: Record<string, string>;
}

/** Whether an entry of a node is its tag and what it holds: nodes, or for a text node its text. */
const isHeld = (entry: [string, unknown]): entry is [string, Ordered[] | string] =>
  typeof entry[1] === 'string' || Array.isArray(entry[1]);

/** The key the parser gives a comment. */
const COMMENT = '#comment';

/** The elements among spans: a comment and other markup have no name. */
const namedSpans = (spans: XmlSpan[]): XmlSpan[] => spans.filter(({ name }) => name !== '');

/** What starts the tag that the parser gives a processing instruction, such as `?xml`. */
const INSTRUCTION = '?';

/** The text of a file, and where the elements are that one of its elements holds. */
interface Within {
  source: string;
  /** Finds the elements, in order. Only an element that a model keeps unread asks for it. */
  spans: () => XmlSpan[];
}

/** An element from the nodes it holds, in order, its attributes, and where it is in its file. */
function fromOrdered(
  nodes: Ordered[],
  { source, spans }: Within,
  attributes: Record<string, string> = {},
): XmlElement {
  const element: XmlElement = { ...attributes, [TEXT_NODE]: '' };
  const parts: XmlPart[] = [];
  let count = 0;
  for (const node of nodes) {
    for (const [tag, held] of Object.entries(node).filter(isHeld)) {
      if (typeof held === 'string') {
        element[TEXT_NODE] += held;
        parts.push({ text: held });
      } else if (tag === COMMENT) {
        parts.push({ comment: text(fromOrdered(held, { source, spans })) });
      } else if (!tag.startsWith(INSTRUCTION)) {
        const at = count;
        count += 1;
        const span = () => spans()[at]!;
        const within = { source, spans: () => namedSpans(span().children) };
        const child = fromOrdered(held, within, node[':@']);
        element[tag] = [...children(element, tag), child];
        const written = () => source.slice(span().start, span().end);
        parts.push({ name: tag, element: child, source: written });
      }
    }
  }
  element[PARTS] = parts;
  return element;
}

/**
 * Parses XML and returns its root element, the one named `root`, if it has one. Parsed with
 * `order`, each element also holds what it holds in order, with its comments, as {@link partsOf}
 * gives them.
 */
export function parseXml(source: string, root: string, order = false): XmlElement | undefined {
  if (!order) {
    return children(parser.parse(source), root)[0];
  }
  let found: XmlSpan[] | undefined;
  const spans = () => (found ??= namedSpans(xmlSpans(source)));
  return children(fromOrdered(orderedParser.parse(source), { source, spans }), root)[0];
}

/** Whether the source is well-formed XML whose root element is `root`. */
export function wellFormed(source: string, root: string): boolean {
  return XMLValidator.validate(source) === true && parseXml(source, root) !== undefined;
}

/** What an element holds, in order, when the parser read it in order. */
export const partsOf = (element: XmlElement): XmlPart[] | undefined => element[PARTS];

/**
 * What a file that holds bytes that are not UTF-8 holds, said as what the library does not know:
 * XML that is not the UTF-8 it says it is does not read as XML, and its model writes other bytes.
 */
export const NOT_UTF8 = 'bytes that are not UTF-8';

/**
 * An XML file that does not read: one not well-formed, with no root element of its kind, or with an
 * element that lacks a value it needs or holds one not in its form.
 */
export class XmlFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XmlFormatError';
  }
}

/** What `parse` gives, or an error that names the file where the parser refuses it. */
function parsedIn<Parsed>(file: string, parse: () => Parsed): Parsed {
  try {
    return parse();
  } catch (error) {
    const message = String(Reflect.get(Object(error), 'message'));
    const why =
      message === TOO_NESTED
        ? `it nests more than ${MOST_NESTED} elements, one in another, such as items under items in the binder`
        : message;
    throw new XmlFormatError(`scriv-tools cannot read ${file}: ${why}.`);
  }
}

/** How {@link readXmlAsync} reads a file. */
export interface XmlReading {
  /** Whether the parser keeps order. */
  order?: boolean;
  /** Where the read notes a file that holds bytes that are not UTF-8, as {@link NOT_UTF8}. */
  unread?: Unread;
}

/**
 * Reads an XML file and returns its root element, parsed with `order` when asked. A file that
 * is not well-formed, as one cut off part-way is, stops: read as far as it goes, it would pass for
 * a smaller file.
 *
 * @throws {@link XmlFormatError} When the file is not well-formed, or has no `root` element.
 * @throws Error What the read of the file throws, as `files` gives it.
 */
export async function readXmlAsync(
  file: string,
  root: string,
  files: Pick<FileReads, 'readFile'>,
  reading: XmlReading = {},
): Promise<XmlElement> {
  return xmlOf(file, await files.readFile(file), root, reading);
}

/**
 * Reads the bytes of an XML file, as {@link readXmlAsync} reads the file, and returns its root element.
 *
 * @throws {@link XmlFormatError} When the bytes are not well-formed, or have no `root` element.
 */
export function xmlOf(
  file: string,
  bytes: Uint8Array,
  root: string,
  { order = false, unread }: XmlReading = {},
): XmlElement {
  const { text: source, utf8 } = utf8Text(bytes);
  if (!utf8) {
    unread?.unknown.add(NOT_UTF8);
  }
  const valid = XMLValidator.validate(source);
  if (valid !== true) {
    const { msg, line } = valid.err;
    throw new XmlFormatError(
      `${file} is not well-formed XML, so the file may be incomplete or damaged. At line ${line}: ${msg}`,
    );
  }
  const element = parsedIn(file, () => parseXml(source, root, order));
  if (!element) {
    throw new XmlFormatError(`${file} has no <${root}> element.`);
  }
  return element;
}

export function children(element: XmlElement | undefined, name: string): XmlElement[] {
  const value = element?.[name];
  return Array.isArray(value) ? value : [];
}

/** The element's text, or `''` when it is missing. */
export function text(element: XmlElement | undefined): string {
  return element?.[TEXT_NODE] ?? '';
}

/** The names of the element's child elements. */
export function childNames(element: XmlElement): string[] {
  return Object.keys(element).filter((name) => Array.isArray(element[name]));
}

/** The element's attributes, each its name and value, in order. */
export function attributesOf(element: XmlElement): [string, string][] {
  return Object.entries(element).flatMap(([name, value]): [string, string][] =>
    name !== TEXT_NODE && typeof value === 'string' ? [[name, value]] : [],
  );
}

/** An element with none of its attributes: its text and what it holds. */
export const withoutAttributes = (element: XmlElement): XmlElement =>
  Object.fromEntries(
    Object.entries(element).filter(([name, value]) => name === TEXT_NODE || Array.isArray(value)),
  );

/** The names of the element's attributes. */
export const attributeNames = (element: XmlElement): string[] =>
  attributesOf(element).map(([name]) => name);
