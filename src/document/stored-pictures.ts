/** The pictures that a document stores in its text, each with the file that a compile writes for it. */
import type { MarkupNode } from '../rtf/markup.ts';
import { pictureKey } from '../rtf/picture-key.ts';
import { pictureBytes } from '../rtf/rich-text-pictures.ts';
import type { Picture } from '../rtf/rich-text.ts';
import type { DocumentText } from './document.ts';

/** What a document's text holds, paragraph by paragraph. */
export interface PicturedText {
  /** Its paragraphs. */
  paragraphs: readonly Pick<DocumentText['paragraphs'][number], 'content'>[];
}

/** A picture that a document stores. */
export interface StoredPicture {
  /** The picture's name, as a piece of the text gives it. */
  name: string;
  /** The file's name beside the compiled text. */
  file: string;
  /** The picture's file. */
  bytes: Uint8Array;
}

/** The pictures of some markup, in order, those in its links and notes too. */
function picturesOf(node: MarkupNode): Picture[] {
  if (node.kind === 'picture') {
    return [node.picture];
  }
  return 'content' in node ? node.content.flatMap(picturesOf) : [];
}

/** Which picture of a name to take: by its key, as a piece gives it, or by its place among them, from 0. */
export type WhichPicture = string | number;

/** The one of some pictures of one name that `which` says. With no such word, all of them are one picture. */
function chosen(named: readonly Picture[], which: WhichPicture | undefined): Picture | undefined {
  if (typeof which === 'number') {
    return named[which];
  }
  if (which !== undefined) {
    return named.find((picture) => pictureKey(picture) === which);
  }
  const [first] = named;
  return named.every(({ rtf }) => rtf === first!.rtf) ? first : undefined;
}

/**
 * The picture of a name that a document stores.
 *
 * @param document - The document's text.
 * @param name - The name, as a piece of the text gives it.
 * @param which - Which one of that name.
 * @returns The picture. None where the document has no such one. Without `which`, none where the
 * document has several of the name that differ, since the name then tells no one of them.
 */
export function storedPicture(
  { paragraphs }: PicturedText,
  name: string,
  which?: WhichPicture,
): StoredPicture | undefined {
  const named = paragraphs
    .flatMap(({ content }) => content.flatMap(picturesOf))
    .filter((picture) => (picture.name ?? '') === name);
  const picture = chosen(named, which);
  return picture?.extension === undefined
    ? undefined
    : { name, file: `${name}.${picture.extension}`, bytes: pictureBytes(picture) };
}

/**
 * Whether a document links to an image by a path.
 *
 * @param document - The document's text.
 * @param path - The path, as a piece of the text gives it.
 */
export const linksImage = ({ paragraphs }: PicturedText, path: string): boolean =>
  paragraphs.some(({ content }) =>
    content.some((node) => node.kind === 'image' && node.path === path),
  );
