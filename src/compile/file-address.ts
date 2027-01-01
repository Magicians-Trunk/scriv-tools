/** The addresses of the links between the files of a compile to many files. */
import { HEX_RADIX } from '../project/files.ts';

/**
 * The characters a link's destination holds of a path part as they are: those a URL's path lets
 * stand, which Markdown reads as written too. Parentheses would end the destination, and `&`
 * could start an entity, so the encoding takes those with the rest.
 */
const AS_WRITTEN = /^[\w.~!*'@$+,;=-]$/;

/** A character as percent-encoded bytes. */
const percentEncoded = (character: string) =>
  Array.from(
    new TextEncoder().encode(character),
    (byte) => `%${byte.toString(HEX_RADIX).toUpperCase().padStart(2, '0')}`,
  ).join('');

/** One part of a path, as a link's or an image's destination holds it. */
export const encodedPart = (part: string) =>
  Array.from(part, (character) =>
    AS_WRITTEN.test(character) ? character : percentEncoded(character),
  ).join('');

/**
 * The way to a file from another's folder, as a link's destination holds it: each part encoded.
 * Both are paths from the output's top folder.
 */
export function fileLinkPath(from: string, to: string): string {
  const folder = from.split('/').slice(0, -1);
  const target = to.split('/');
  let shared = 0;
  while (shared < folder.length && folder[shared] === target[shared]) {
    shared += 1;
  }
  const up = folder.slice(shared).map(() => '..');
  return [...up, ...target.slice(shared).map(encodedPart)].join('/');
}

/** The address of a link from one file to another. */
export type FileAddress = (from: string, to: string) => string;
