/**
 * A project's files written anew: each one is read into its model, and the library writes the model.
 * A save keeps what did not change as the program before it spelled it. This keeps none of that, so
 * the files are the library's own, whichever program wrote the text that they hold.
 */
import * as path from 'pathe';
import { compileXml } from '../compile/compile-xml.ts';
import { scrformat } from '../compile/scrformat.ts';
import { commentsFile, documentRtf } from '../document/document.ts';
import type { Comment, DocumentText } from '../document/document.ts';
import { same } from '../rtf/rich-text.ts';
import { rtfAnew, saysTheSame } from '../rtf/rtf-anew.ts';
import { newUnread } from '../xml/xml-codec.ts';
import type { Codec, XmlNode } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { xmlOf } from '../xml/xml.ts';
import { documentChecksums } from './document-checksums.ts';
import { latin1Bytes, latin1Text, textBytes, utf8Text } from './files.ts';
import { itemFileAt } from './item-folders.ts';
import { readProjectFiles, writeProjectFiles } from './project-files.ts';
import { favoritesFile, preferencesFile } from './project-settings.ts';
import { stylesFile } from './project-styles.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { scrivxFile } from './scrivx.ts';
import type { Scrivx } from './scrivx.ts';
import { isSittingFile } from './sitting-files.ts';
import { snapshotIndexesFile, snapshotsFile } from './snapshots.ts';
import { namingStops, refuseUnknown, UnsupportedError } from './unsupported.ts';

/** What the text of an XML element starts with when it is RTF. */
const RTF = '{\\rtf';

/** How to write a file anew, from its path in the project and its bytes. */
type WriteAnew = (file: string, bytes: Uint8Array) => Uint8Array;

/** An element with each RTF that it holds, or that an element in it holds, written anew. */
function nodeAnew(node: XmlNode): XmlNode {
  const { content } = node;
  if (typeof content === 'string') {
    return node.cdata && content.startsWith(RTF) ? { ...node, content: rtfAnew(content) } : node;
  }
  return content
    ? { ...node, content: content.map((held) => ('comment' in held ? held : nodeAnew(held))) }
    : node;
}

/** How to write the XML files of a codec anew. A file that ends with a new line still does. */
const xmlAnew =
  <T>(codec: Codec<T>): WriteAnew =>
  (file, bytes) => {
    const unread = newUnread();
    const model = codec.read(
      xmlOf(file, bytes, codec.name, { order: codec.ordered, unread }),
      unread,
    );
    refuseUnknown(file, unread);
    const lastLine = utf8Text(bytes).text.endsWith('\n');
    return textBytes(writeXml(nodeAnew(codec.write(model)), lastLine));
  };

/** A file with no form but its words. */
const asItIs: WriteAnew = (_file, bytes) => bytes;

/** How to write each file of a project, by its path there. The first that matches a file is its own. */
const WRITERS: readonly [RegExp, WriteAnew][] = [
  [/^[^/]+\.scrivx$/, xmlAnew(scrivxFile)],
  [/^Files\/styles\.xml$/, xmlAnew(stylesFile)],
  [/^Settings\/compile\.xml$/, xmlAnew(compileXml)],
  [/^Settings\/projectpreferences\.xml$/, xmlAnew(preferencesFile)],
  [/^Settings\/favorites\.xml$/, xmlAnew(favoritesFile)],
  [/^Settings\/Compile Formats\/[^/]+\.scrformat$/, xmlAnew(scrformat)],
  [/^Snapshots\/[^/]+\/index\.xml$/, xmlAnew(snapshotsFile)],
  [/^Snapshots\/[^/]+\/snapshot\.indexes$/, xmlAnew(snapshotIndexesFile)],
  [/^Files\/Data\/[^/]+\/[^/]+\.comments$/, xmlAnew(commentsFile)],
  [
    /^(?:Files\/Data|Snapshots)\/[^/]+\/[^/]+\.rtf$/,
    (_file, bytes) => latin1Bytes(rtfAnew(latin1Text(bytes))),
  ],
  [/^Files\/Data\/[^/]+\/(?:(?:content|notes)\.styles|synopsis\.txt)$/, asItIs],
  [/^Files\/(?:version\.txt|Data\/docs\.checksum)$/, asItIs],
];

/**
 * A file of a project, written anew.
 *
 * @throws {@link UnsupportedError} When the library does not write such a file, or when a new write
 *   would lose something that the file holds.
 */
function fileAnew(file: string, bytes: Uint8Array): Uint8Array {
  if (isSittingFile(file)) {
    return bytes;
  }
  const write = WRITERS.find(([name]) => name.test(file))?.[1];
  if (!write) {
    throw new UnsupportedError(
      `a new write of ${file}, a file that scriv-tools does not write`,
      'Take the file out of the project',
    );
  }
  return write(file, bytes);
}

/**
 * Writes each file of a project anew, in the files that hold it, and makes its checksums match. The
 * project then holds the same binder, texts, comments, styles and settings, all in files that
 * scriv-tools wrote. A second write changes nothing.
 *
 * @param project - The project, with all its files in memory, as `newProjectFromSection` gives it.
 * @throws {@link UnsupportedError} When a new write would lose something that a file holds, or when
 *   the project holds a file that scriv-tools does not write, such as a picture. It names the file,
 *   and the item that the file is of. The function changes no file then.
 *
 * @example
 * ```ts
 * const { project } = await newProjectFromSection(source, id, folder, 'Guide', NEUTRAL_DEVICE);
 * await writeAnew(project);
 * ```
 */
export async function writeAnew(project: Project): Promise<void> {
  const { dir, files } = project;
  const titles = new Map(flatten(project.binder).map(({ id, title }) => [id, title]));
  const written: [string, Uint8Array][] = [];
  for (const [file, bytes] of files.all()) {
    const inside = path.relative(dir, file);
    const id = itemFileAt(file)?.id;
    const where = id === undefined ? `in ${inside}` : `in ${inside}, of "${titles.get(id)}"`;
    const anew = await namingStops(
      () => Promise.resolve(fileAnew(inside, bytes)),
      () => where,
      id,
    );
    written.push([file, anew]);
  }
  await files.writeAll(written);
  const held = await readProjectFiles(dir, files);
  held.checksums = await documentChecksums(project);
  await writeProjectFiles(dir, held, files);
}

/**
 * Whether two project files, `.scrivx`, hold the same, but for the stamp of the save that wrote each.
 *
 * @param one - The bytes of a project file.
 * @param other - The bytes of the project file to compare it with.
 * @returns Whether they hold the same.
 * @throws {@link XmlFormatError} When one of them is not a project file.
 */
export const sameProjectFile = (one: Uint8Array, other: Uint8Array): boolean =>
  same(withoutStamp(one), withoutStamp(other));

/** What a project file holds, but for the stamp of the save that wrote it. */
function withoutStamp(bytes: Uint8Array): Partial<Scrivx> {
  const root = xmlOf('The project file', bytes, scrivxFile.name, { order: scrivxFile.ordered });
  const held: Partial<Scrivx> = scrivxFile.read(root, newUnread());
  delete held.modified;
  delete held.modId;
  return held;
}

/** What a comment says of itself, besides its text. */
function aboutComment(comment: Comment): Partial<Comment> {
  const about: Partial<Comment> = { ...comment };
  delete about.text;
  return about;
}

/**
 * Whether two texts hold the same, whichever program wrote each one: the same words, looks, styles and
 * comments. The version of macOS that wrote a text, and what its RTF lists and does not use, are no
 * part of it.
 *
 * @param one - A text.
 * @param other - The text to compare it with.
 * @returns Whether they hold the same.
 */
export const holdsTheSame = (one: DocumentText, other: DocumentText): boolean =>
  same(one.styleIds, other.styleIds) &&
  same(one.comments.map(aboutComment), other.comments.map(aboutComment)) &&
  saysTheSame(documentRtf(one), documentRtf(other)) &&
  one.comments.every(({ text }, at) =>
    saysTheSame(documentRtf(text), documentRtf(other.comments[at]!.text)),
  );
