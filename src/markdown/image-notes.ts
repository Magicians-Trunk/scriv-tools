/** The notes and pictures that an image in Markdown stands for. */
import type { Image } from 'mdast';
import type { Atom } from './markdown-tree.ts';
import { isWebPicture } from './web-pictures.ts';

/** A note is an image to this address: an image is a real inline node wherever it sits in a line. */
export const NOTE_ADDRESS = 'scrivener:note';

/** What the place of a note is called, where the note has no name of its own. */
export const PLACE_NAME = 'note';

/** Images to these addresses add a note of that kind, their alternative text its text. */
const NEW_NOTES: Record<string, Atom['added']> = {
  'scrivener:annotation': 'annotation',
  'scrivener:preserved': 'preserved',
};

/** The file that an address of a picture names. One that decodes to nothing is a path as it stands. */
export function fileOf(address: string): string {
  try {
    return decodeURIComponent(address);
  } catch {
    return address;
  }
}

/**
 * The note or picture that an image adds, which its own words show. None for the place of a note
 * that the paragraph holds, and none for a picture on another site, which is its words.
 */
export function wordedNote(node: Image): Atom | undefined {
  const added = NEW_NOTES[node.url];
  if (added) {
    return { value: node.alt!, added };
  }
  return node.url === NOTE_ADDRESS || isWebPicture(node)
    ? undefined
    : { value: fileOf(node.url), image: true };
}
