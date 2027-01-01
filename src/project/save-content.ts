/**
 * A file's content as a save compares and writes it: as it is on disk, and as its model writes
 * it. The library reads a `.scrivx`, search index, compile format or settings file whose bytes
 * are not all UTF-8, but a save does not write it again, and says so. A save never writes over a
 * version, recents, `ui.ini`, Quick Look preview, synopsis or style-ID file whose bytes are not all
 * UTF-8: a save that would change one writes nothing (`refuseOverNotUtf8`).
 */
import * as path from 'pathe';
import { bytesIfThere } from './file-reads.ts';
import type { FileReads } from './file-reads.ts';
import { latin1Bytes, latin1Text, textBytes, utf8Text } from './files.ts';
import type { Project } from './project.ts';
import { stylesFile, stylesXml } from './project-styles.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { refuseNotUtf8 } from './unsupported.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec } from '../xml/xml-codec.ts';
import { xmlOf } from '../xml/xml.ts';

/** A file's new content, or `undefined` to remove it. */
export type FileContent = string | undefined;

/**
 * A save writes RTF in Latin-1, with its other characters escaped, and the checksums too, whose
 * every byte then comes back as Scrivener wrote it. Everything else is UTF-8.
 */
const isLatin1 = (file: string) =>
  path.extname(file) === '.rtf' || path.basename(file) === 'docs.checksum';

/** A file's content as the bytes that a save writes. */
export const bytesOf = (file: string, content: string) =>
  isLatin1(file) ? latin1Bytes(content) : textBytes(content);

/** The content that a file's bytes hold. */
const contentOf = (file: string, bytes: Uint8Array) =>
  isLatin1(file) ? latin1Text(bytes) : utf8Text(bytes).text;

/** The content of a file from its bytes, `undefined` when there is no such file. */
export const contentIn = (file: string, bytes: Uint8Array | undefined): FileContent =>
  bytes && contentOf(file, bytes);

/** The file's content as it is on disk, `undefined` when there is no such file. */
export const onDiskAsync = async (reads: FileReads, file: string): Promise<FileContent> =>
  contentIn(file, await bytesIfThere(reads, file));

/**
 * Refuses to write over or remove a document file in UTF-8, such as a synopsis or style IDs, whose
 * bytes on disk are not all UTF-8, as an edited or an empty synopsis would.
 */
export function refuseOverNotUtf8(file: string, bytes: Uint8Array | undefined): void {
  if (bytes && !isLatin1(file)) {
    refuseNotUtf8(file, bytes);
  }
}

/**
 * An XML file as its model would write it, so that a save writes it only when its model changed.
 * A save leaves a file that an older Scrivener wrote differently as it is, until something in it
 * changes. A file that is not there has none.
 */
export function asWritten<T>(
  file: string,
  bytes: Uint8Array | undefined,
  codec: Codec<T>,
): FileContent {
  return bytes && writeXml(codec.write(modelIn(file, bytes, codec)));
}

/** The model that a file's bytes hold. */
export const modelIn = <T>(file: string, bytes: Uint8Array, codec: Codec<T>): T =>
  codec.read(xmlOf(file, bytes, codec.name, { order: codec.ordered }), newUnread());

/** Each project's styles file as a save last read it, and as its model writes it. */
const stylesRead = new WeakMap<Project, { text: FileContent; written: FileContent }>();

/**
 * The styles file as its model would write it, as `asWritten` gives it. The library parses it
 * again only when the file is not as the project's last save read it, because a parse of it reads
 * every style's sample. It takes the file's bytes, so nothing waits between the look at what the
 * last save read and the change to it. `fontOf` gives the font for a style that has none, as the save
 * gives it, so that a style with none is no change.
 */
export function stylesAsWritten(
  project: Project,
  file: string,
  bytes: Uint8Array | undefined,
  fontOf: FontOf,
): FileContent {
  const text = contentIn(file, bytes);
  const read = stylesRead.get(project);
  if (read && read.text === text) {
    return read.written;
  }
  const written = bytes && stylesXml(modelIn(file, bytes, stylesFile).styles, fontOf);
  stylesRead.set(project, { text, written });
  return written;
}
