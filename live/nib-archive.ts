/**
 * Reads the text of the controls in a compiled interface file of a macOS app, a `.nib` in Apple's
 * NIBArchive form. The file starts with `NIBArchive`, then gives where its objects, keys, values and
 * class names are. Each object names its class and its run of values, and each value names its key.
 */

/** The bytes at the start of each NIBArchive file. */
const MAGIC = 'NIBArchive';

/** Where the header's counts and offsets start: after the magic and two numbers of its version. */
const HEADER_START = MAGIC.length + 8;

/** The kinds of a value, by the byte that the file gives for each. */
const VALUE_KIND = {
  int8: 0,
  int16: 1,
  int32: 2,
  int64: 3,
  true: 4,
  false: 5,
  float: 6,
  double: 7,
  data: 8,
  nil: 9,
  object: 10,
} as const;

/** The size in bytes of a whole number that the file gives in four bytes. */
const INT32 = 4;

/** The size in bytes of each kind of value that has a size of its own. */
const SIZE: ReadonlyMap<number, number> = new Map([
  [VALUE_KIND.int8, 1],
  [VALUE_KIND.int16, 2],
  [VALUE_KIND.int32, INT32],
  [VALUE_KIND.int64, 8],
  [VALUE_KIND.float, INT32],
  [VALUE_KIND.double, 8],
  [VALUE_KIND.object, INT32],
]);

/** The bit of a byte of a variable-length number that marks its last byte. */
const LAST_BYTE = 0x80;

/** The bits of a byte of a variable-length number that hold the number. */
const NUMBER_BITS = 0x7f;

/** How many bits of the number each byte holds. */
const BITS_PER_BYTE = 7;

/** One value of an object: its key, and its bytes, or the object that it names. */
interface NibValue {
  key: string;
  data?: Uint8Array;
  object?: number;
}

/** One object of the archive: its class, and its values. */
interface NibObject {
  className: string;
  values: NibValue[];
}

/** A text of a control: the class of the object that holds it, its key and its words. */
export interface NibText {
  className: string;
  key: string;
  text: string;
}

/** Reads the archive's bytes from the start, one part after another. */
class Reader {
  /** The archive's bytes. */
  private readonly bytes: Uint8Array;

  /** Where the next read starts. */
  at: number;

  constructor(bytes: Uint8Array, at: number) {
    this.bytes = bytes;
    this.at = at;
  }

  /** A variable-length number, whose last byte has its top bit set. */
  number(): number {
    let value = 0;
    for (let shift = 0; ; shift += BITS_PER_BYTE) {
      const byte = this.bytes[this.at++];
      if (byte === undefined) {
        throw new Error('The NIBArchive file ends inside a number.');
      }
      value += (byte & NUMBER_BITS) * 2 ** shift;
      if (byte & LAST_BYTE) {
        return value;
      }
    }
  }

  /** The next `length` bytes. */
  take(length: number): Uint8Array {
    const taken = this.bytes.subarray(this.at, this.at + length);
    this.at += length;
    return taken;
  }

  /** A whole number of four bytes, low byte first. */
  int32(): number {
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.at, INT32);
    this.at += INT32;
    return view.getUint32(0, true);
  }
}

/** The text of bytes in UTF-8. */
const decoded = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** The keys of the archive, in order. */
function keysOf(bytes: Uint8Array, count: number, offset: number): string[] {
  const reader = new Reader(bytes, offset);
  return Array.from({ length: count }, () => decoded(reader.take(reader.number())));
}

/** One value, read where the reader is. */
function valueAt(reader: Reader, keys: readonly string[]): NibValue {
  const key = keys[reader.number()]!;
  const kind = reader.take(1)[0]!;
  if (kind === VALUE_KIND.data) {
    return { key, data: reader.take(reader.number()) };
  }
  if (kind === VALUE_KIND.object) {
    return { key, object: reader.int32() };
  }
  reader.at += SIZE.get(kind) ?? 0;
  return { key };
}

/** The class names of the archive, in order. Each can have extra numbers, which this skips. */
function classesOf(bytes: Uint8Array, count: number, offset: number): string[] {
  const reader = new Reader(bytes, offset);
  return Array.from({ length: count }, () => {
    const length = reader.number();
    const extras = reader.number();
    reader.at += INT32 * extras;
    return decoded(reader.take(length)).replace(/\0+$/, '');
  });
}

/**
 * The objects of a NIBArchive file.
 *
 * @param bytes - The file's bytes.
 * @returns Each object, with its class and its values.
 * @throws Error When the file is no NIBArchive.
 */
function readNib(bytes: Uint8Array): NibObject[] {
  if (decoded(bytes.subarray(0, MAGIC.length)) !== MAGIC) {
    throw new Error('The file is no NIBArchive.');
  }
  const header = new Reader(bytes, HEADER_START);
  const objectCount = header.int32();
  const objectOffset = header.int32();
  const keyCount = header.int32();
  const keyOffset = header.int32();
  const valueCount = header.int32();
  const valueOffset = header.int32();
  const classCount = header.int32();
  const classOffset = header.int32();
  const keys = keysOf(bytes, keyCount, keyOffset);
  const valueReader = new Reader(bytes, valueOffset);
  const values = Array.from({ length: valueCount }, () => valueAt(valueReader, keys));
  const classes = classesOf(bytes, classCount, classOffset);
  const reader = new Reader(bytes, objectOffset);
  return Array.from({ length: objectCount }, () => {
    const className = classes[reader.number()]!;
    const first = reader.number();
    return { className, values: values.slice(first, first + reader.number()) };
  });
}

/** The text of a string object: its bytes under `NS.bytes`. */
function stringOf(objects: readonly NibObject[], index: number | undefined): string | undefined {
  const bytes = index === undefined ? undefined : objects[index]?.values.find(isBytes)?.data;
  return bytes && decoded(bytes);
}

/** Whether a value holds the bytes of a string. */
const isBytes = ({ key }: NibValue) => key === 'NS.bytes';

/**
 * The texts that the objects of a NIBArchive file hold under the keys given.
 *
 * @param bytes - The file's bytes.
 * @param keys - The keys of the texts, such as `NSContents`.
 * @returns Each text, with the class of its object and its key, in the file's order.
 */
export function nibTexts(bytes: Uint8Array, keys: ReadonlySet<string>): NibText[] {
  const objects = readNib(bytes);
  return textsOf(objects, objects, keys);
}

/** The texts that some objects of an archive hold under the keys given. */
function textsOf(
  objects: readonly NibObject[],
  some: readonly NibObject[],
  keys: ReadonlySet<string>,
): NibText[] {
  return some.flatMap(({ className, values }) =>
    values.flatMap(({ key, object }) => {
      const text = keys.has(key) ? stringOf(objects, object) : undefined;
      return text?.trim() ? [{ className, key, text }] : [];
    }),
  );
}

/** The keys under which a view holds what is inside it: its subviews, an array's items and a cell. */
const INSIDE = new Set([
  'NSSubviews',
  'UINibEncoderEmptyKey',
  'NSCell',
  'NSContentView',
  'NSDocView',
]);

/** The index of the object that an object names under a key. */
const valueOf = (object: NibObject, key: string) =>
  object.values.find((value) => value.key === key)?.object;

/** The object at an index, with each object inside it, each once. */
function within(objects: readonly NibObject[], index: number, found: Set<number>): Set<number> {
  if (!found.has(index)) {
    found.add(index);
    for (const { key, object } of objects[index]!.values) {
      if (object !== undefined && INSIDE.has(key)) {
        within(objects, object, found);
      }
    }
  }
  return found;
}

/**
 * The texts of the view that an outlet of a NIBArchive file names, and of each control inside it,
 * such as the view of one tab of a window that its app puts in place when it runs.
 *
 * @param bytes - The file's bytes.
 * @param outlet - The outlet's name, such as `importView`.
 * @param keys - The keys of the texts, such as `NSContents`.
 * @returns Each text, with the class of its object and its key, in the file's order.
 * @throws Error When the file has no outlet of the name.
 */
export function nibOutletTexts(
  bytes: Uint8Array,
  outlet: string,
  keys: ReadonlySet<string>,
): NibText[] {
  const objects = readNib(bytes);
  const connector = objects.find(
    (object) =>
      object.className === 'NSNibOutletConnector' &&
      stringOf(objects, valueOf(object, 'NSLabel')) === outlet,
  );
  const view = connector && valueOf(connector, 'NSDestination');
  if (view === undefined) {
    throw new Error(`The file has no outlet "${outlet}".`);
  }
  const inside = [...within(objects, view, new Set())].toSorted((one, other) => one - other);
  return textsOf(
    objects,
    inside.map((index) => objects[index]!),
    keys,
  );
}
