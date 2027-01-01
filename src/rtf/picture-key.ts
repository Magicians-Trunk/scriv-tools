/** Which picture an embedded one is: two that differ can have one name. */
import type { Picture } from './rich-text.ts';

/** The start and the factor of a 32-bit FNV-1a hash. */
const HASH_START = 0x811c9dc5;
const HASH_FACTOR = 0x01000193;

/** The key of each picture that a reader asked for, since a picture can be large. */
const keys = new WeakMap<Picture, string>();

/** A hash of a picture's RTF, as a whole number. */
function hashOf({ rtf }: Picture): number {
  let hash = HASH_START;
  for (let at = 0; at < rtf.length; at += 1) {
    hash = Math.imul(hash ^ rtf.charCodeAt(at), HASH_FACTOR);
  }
  return hash >>> 0;
}

/**
 * The key of an embedded picture, which is the same for one that comes twice.
 *
 * @param picture - The picture.
 * @returns The key.
 */
export function pictureKey(picture: Picture): string {
  const key = keys.get(picture) ?? `${picture.rtf.length}-${hashOf(picture)}`;
  keys.set(picture, key);
  return key;
}
