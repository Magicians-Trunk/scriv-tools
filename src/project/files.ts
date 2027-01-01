import * as path from 'pathe';
import type { FileReads } from './file-reads.ts';

/**
 * Whether a path is outside a folder: neither the folder nor in it. A name in the folder that
 * starts with two dots, such as `..x.png`, is inside. A path on another drive is outside.
 *
 * @param folder - The folder.
 * @param at - The path, resolved.
 * @returns Whether it is outside.
 */
export function isOutside(folder: string, at: string): boolean {
  const relative = path.relative(folder, at);
  return relative === '..' || relative.startsWith('../') || path.isAbsolute(relative);
}

/** Whether a file, by its path, is the Finder's `.DS_Store`, which is not the project's. */
export const finderFile = (file: string) => path.basename(file) === '.DS_Store';

/**
 * The path of every file under a folder, from the folder, in the order that the folders list them. It
 * reads no file.
 *
 * @param files - Where the files are.
 * @param folder - The folder.
 * @returns Each file's path from the folder.
 */
export async function pathsUnder(
  files: Pick<FileReads, 'readdir' | 'stat'>,
  folder: string,
): Promise<string[]> {
  const found: string[] = [];
  for (const name of await files.readdir(folder)) {
    const full = path.join(folder, name);
    if ((await files.stat(full)).isDirectory()) {
      const under = await pathsUnder(files, full);
      found.push(...under.map((file) => path.join(name, file)));
    } else {
      found.push(name);
    }
  }
  return found;
}

/**
 * Every file under a folder, in the order that {@link pathsUnder} gives them. It reads one file
 * after another.
 *
 * @param files - Where the files are.
 * @param folder - The folder.
 * @param leftOut - Whether a file, by its path from the folder, stays out. The function does
 *   not read a file that it leaves out.
 * @returns Each file's path from the folder, and its bytes.
 */
export async function filesUnderAsync(
  files: FileReads,
  folder: string,
  leftOut: (file: string) => boolean = () => false,
): Promise<[string, Uint8Array][]> {
  const found: [string, Uint8Array][] = [];
  for (const file of await pathsUnder(files, folder)) {
    if (!leftOut(file)) {
      found.push([file, await files.readFile(path.join(folder, file))]);
    }
  }
  return found;
}

/** Whether two files hold the same bytes. None for a file that is not there, which only another such is. */
export const sameBytes = (one: Uint8Array | undefined, other: Uint8Array | undefined): boolean =>
  one === other ||
  (one !== undefined &&
    one.length === other?.length &&
    one.every((byte, at) => byte === other[at]));

/** Decodes as the disk holds it: a byte-order mark stays, so a file writes back as it was. */
const utf8 = new TextDecoder('utf-8', { ignoreBOM: true });
const encoder = new TextEncoder();

/**
 * A file's text, as UTF-8. A byte that is not UTF-8 reads as U+FFFD.
 *
 * @param files - The file system that holds it.
 * @param file - Its path.
 * @returns Its text.
 */
export const readTextAsync = async (
  files: Pick<FileReads, 'readFile'>,
  file: string,
): Promise<string> => utf8.decode(await files.readFile(file));

/** Decodes as {@link readTextAsync} does, but throws on a byte that is not UTF-8. */
const strictUtf8 = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });

/**
 * Bytes read as UTF-8: their text, and whether every byte is UTF-8. When one is not, it reads as
 * U+FFFD, and the text no longer writes back as those bytes.
 */
export interface Utf8Text {
  /** The text, a byte-order mark kept. */
  text: string;
  /** Whether every byte read as UTF-8, so that the text writes back as the same bytes. */
  utf8: boolean;
}

/**
 * Reads bytes as UTF-8, and says whether they all are.
 *
 * @param bytes - The bytes.
 * @returns Their text, and whether it writes back as the same bytes.
 */
export function utf8Text(bytes: Uint8Array): Utf8Text {
  try {
    return { text: strictUtf8.decode(bytes), utf8: true };
  } catch {
    return { text: utf8.decode(bytes), utf8: false };
  }
}

/** The bytes that a file in another encoding can start with, longest first, by the encoding's name. */
const ENCODING_MARKS: readonly [string, readonly number[]][] = [
  ['UTF-32', [0xff, 0xfe, 0x00, 0x00]],
  ['UTF-32', [0x00, 0x00, 0xfe, 0xff]],
  ['UTF-16', [0xff, 0xfe]],
  ['UTF-16', [0xfe, 0xff]],
];

/**
 * Why bytes are no text in UTF-8, as the end of a sentence. It names the encoding where a
 * byte-order mark tells it.
 *
 * @param bytes - The bytes.
 * @returns The reason, or none where they are UTF-8.
 */
export function whyNotUtf8(bytes: Uint8Array): string | undefined {
  if (utf8Text(bytes).utf8) {
    return undefined;
  }
  const marked = ENCODING_MARKS.find(([, mark]) => mark.every((byte, at) => bytes[at] === byte));
  return marked === undefined ? 'it is not in UTF-8' : `it is in ${marked[0]}, not in UTF-8`;
}

/** The error of a file that a command would save what it read of, by why it can't read it. */
export const unreadable = (file: string, why: string) =>
  new Error(
    `The command can't read ${file}, since ${why}. Save the file in UTF-8, then run the command again.`,
  );

/**
 * The text of a file that a person edits, for a command that saves what it reads.
 *
 * @param file - The file's name, for the error.
 * @param bytes - What the file holds.
 * @throws Error Where it is not in UTF-8, since the text would lose each byte that is not.
 */
export function onlyUtf8(file: string, bytes: Uint8Array): string {
  const why = whyNotUtf8(bytes);
  if (why !== undefined) {
    throw unreadable(file, why);
  }
  return utf8Text(bytes).text;
}

/**
 * Text as UTF-8 bytes.
 *
 * @param text - The text.
 * @returns Its bytes, with no byte-order mark added.
 */
export const textBytes = (text: string): Uint8Array => encoder.encode(text);

/**
 * A new ID, as Scrivener writes them.
 *
 * @returns A random UUID, in capitals.
 */
export const newId = () => crypto.randomUUID().toUpperCase();

/** Windows' code page, which reads as Latin-1 does but for the bytes 0x80 to 0x9F. */
const windows1252 = new TextDecoder('windows-1252');

/**
 * The text of Latin-1 bytes already read or written, by the bytes themselves: once a save writes
 * a document's RTF, the next save reads it again without a second decode. Nothing changes bytes
 * once the library reads or writes them, so the text stays theirs.
 */
const latin1Texts = new WeakMap<Uint8Array, string>();

/** The first of the bytes that Windows-1252 and Latin-1 read differently, 0x80 to 0x9F. */
const C1_FIRST = 0x80;

/** The byte after the last of those that Windows-1252 and Latin-1 read differently. */
const C1_END = 0xa0;

/** The largest Latin-1 character code, U+00FF. */
const LARGEST_LATIN1 = 0xff;

/** The radix of hexadecimal digits. */
export const HEX_RADIX = 16;

/** The space, the first printable ASCII character. */
export const SPACE = 0x20;

/** The delete character, the last ASCII character, which is not a printable one. */
export const DELETE = 0x7f;

/** The first character code past ASCII. */
export const FIRST_NON_ASCII = 0x80;

/**
 * Latin-1 is one byte a character, which `TextDecoder` does not offer: its `latin1` is Windows'.
 * Bytes with none of the characters the two read differently go through the decoder.
 *
 * @param bytes - The bytes.
 * @returns The text, a character for each byte.
 */
export function latin1Text(bytes: Uint8Array): string {
  const known = latin1Texts.get(bytes);
  if (known !== undefined) {
    return known;
  }
  let text = '';
  if (!bytes.some((byte) => byte >= C1_FIRST && byte < C1_END)) {
    text = windows1252.decode(bytes);
  } else {
    const CHUNK = 8192;
    for (let at = 0; at < bytes.length; at += CHUNK) {
      text += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
    }
  }
  latin1Texts.set(bytes, text);
  return text;
}

/**
 * Text as Latin-1 bytes.
 *
 * @param text - The text, each character of it from U+0000 to U+00FF.
 * @returns A byte for each character, the low byte of its code.
 */
export function latin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  let latin1 = true;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    bytes[at] = code;
    latin1 &&= code <= LARGEST_LATIN1;
  }
  // Only text of Latin-1 characters reads back from its bytes as itself.
  if (latin1) {
    latin1Texts.set(bytes, text);
  }
  return bytes;
}

/**
 * Bytes as lowercase hexadecimal, as RTF holds a picture.
 *
 * @param bytes - The bytes.
 * @returns Two digits for each byte, with nothing between.
 */
export const hexOf = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(2, '0')).join('');

/** Hexadecimal as bytes. */
export const hexBytes = (hex: string): Uint8Array =>
  Uint8Array.from({ length: Math.floor(hex.length / 2) }, (_, at) =>
    Number.parseInt(hex.slice(at * 2, at * 2 + 2), HEX_RADIX),
  );

/** Bytes as Base64. */
export const base64Of = (bytes: Uint8Array): string => btoa(latin1Text(bytes));

/** Base64 as bytes. */
export const base64Bytes = (written: string): Uint8Array => latin1Bytes(atob(written));
