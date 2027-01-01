/** The size of the page of an embedded PDF, from the bytes of its file. */
import { unzlibSync } from 'fflate';
import type { Size } from '../edit/picture-size.ts';

/** The types of the objects that give a page its box: the page, then the list that it is in. */
const PAGE_OBJECTS = [/\/Type\s*\/Page\b/, /\/Type\s*\/Pages\b/];

/** The box of a page: the corner that it starts at, and the corner across from it. */
const MEDIA_BOX = /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/;

/** What ends an object in a PDF. */
const OBJECT_END = 'endobj';

/** The type of a list of objects, which PDF 1.5 can write compressed (ISO 32000-1, 7.5.7). */
const OBJECT_LIST = /\/Type\s*\/ObjStm\b/;

/** Where the first object of a list starts in its data. */
const FIRST = /\/First\s+(\d+)/;

/** What the data of a stream stands between, after the object's own entries. */
const STREAM = /\bstream\r?\n([\s\S]*)endstream/d;

/** The one compression of a list of objects that is read. */
const DEFLATED = '/FlateDecode';

/** Bytes as text, a character for each byte. */
const textOf = (bytes: Uint8Array): string => new TextDecoder('latin1').decode(bytes);

/** The data of a stream, from its bytes in the file. None where it does not decompress. */
function inflated(bytes: Uint8Array): Uint8Array | undefined {
  try {
    return unzlibSync(bytes);
  } catch {
    return undefined;
  }
}

/**
 * The objects in a list of them. The list starts with the number of each and where it starts, after
 * the place of the first.
 */
function listedObjects(list: string, bytes: Uint8Array): string[] {
  const [start, end] = STREAM.exec(list)?.indices?.[1] ?? [0, 0];
  const entries = list.slice(0, start);
  const data = bytes.subarray(start, end);
  const read = entries.includes(DEFLATED) ? inflated(data) : data;
  if (read === undefined) {
    return [];
  }
  const text = textOf(read);
  const first = Number(FIRST.exec(entries)?.[1] ?? 0);
  const places = (text.slice(0, first).match(/\d+/g) ?? []).filter((_, at) => at % 2 === 1);
  const starts = places.map((place) => first + Number(place));
  return starts.map((from, at) => text.slice(from, starts[at + 1]));
}

/** The objects of a PDF, those in its lists too. */
function objectsOf(bytes: Uint8Array): string[] {
  let from = 0;
  return textOf(bytes)
    .split(OBJECT_END)
    .flatMap((object) => {
      const at = from;
      from += object.length + OBJECT_END.length;
      return OBJECT_LIST.test(object)
        ? listedObjects(object, bytes.subarray(at, at + object.length))
        : [object];
    });
}

/**
 * The width and the height of the first page of a PDF, in whole points.
 *
 * @param bytes - The bytes of its file.
 * @returns Its size. None where no object of a page that can be read gives a box.
 */
export function pdfPageSize(bytes: Uint8Array): Size | undefined {
  const objects = objectsOf(bytes);
  const box = PAGE_OBJECTS.map((type) =>
    MEDIA_BOX.exec(objects.find((object) => type.test(object)) ?? ''),
  ).find((found) => found !== null);
  if (!box) {
    return undefined;
  }
  const [left, bottom, right, top] = box.slice(1).map(Number);
  return { width: Math.round(right! - left!), height: Math.round(top! - bottom!) };
}
