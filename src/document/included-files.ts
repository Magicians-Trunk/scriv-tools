/**
 * The text files on the disk that `<$include:path>`, or a link to a file on `<$include>`, brings into a
 * compile. Only plain text in UTF-8 and RTF files are included, and only their text, as Scrivener's
 * Help says of `<$include>`.
 */
import * as path from 'pathe';
import { placeholderText } from '../compile/placeholder-syntax.ts';
import { latin1Text } from '../project/files.ts';
import type { LeftOut } from '../compile/left-out.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { readRtfSyntax, rtfIn } from '../rtf/rtf-syntax.ts';
import type { RtfToken } from '../rtf/rtf-syntax.ts';
import { firstWord } from '../rtf/rtf-text.ts';
import { foundAt } from './compiled-images.ts';
import type { MissingImage } from './compiled-images.ts';
import { readDocumentText } from './document.ts';
import { fileAt, imageSourceOf } from './image-source.ts';
import type { ImageNaming } from './image-source.ts';

/** What starts the address of a file. */
const FILE_URL = 'file:';

/** The groups of RTF that hold a footnote or a comment of another word processor. */
const NOTE_GROUPS: ReadonlySet<string | undefined> = new Set(['footnote', 'annotation']);

/** The text of a node, without its footnotes, its annotations and its images. */
function nodeText(node: MarkupNode): string {
  if (node.kind === 'text') {
    return node.text;
  }
  if (node.kind === 'placeholder') {
    return placeholderText(node);
  }
  return node.kind === 'link' || node.kind === 'preserved' ? textOf(node.content) : '';
}

/** The text of markup. */
const textOf = (nodes: readonly MarkupNode[]): string => nodes.map(nodeText).join('');

/** Whether a node is, or holds, a footnote, an annotation or an image, which `nodeText` leaves out. */
const holdsNote = (node: MarkupNode): boolean =>
  node.kind === 'link' || node.kind === 'preserved'
    ? node.content.some(holdsNote)
    : NOTES.has(node.kind);

/** The kinds of node that `holdsNote` finds. */
const NOTES: ReadonlySet<MarkupNode['kind']> = new Set([
  'footnote',
  'annotation',
  'picture',
  'image',
]);

/** Whether a part of RTF is, or holds, a note of another word processor. */
const holdsNoteGroup = (token: RtfToken): boolean =>
  token.kind === 'group' &&
  (NOTE_GROUPS.has(firstWord(token)) || token.tokens.some(holdsNoteGroup));

/** What the read of a file gives. */
interface FileText {
  lines: string[];
  /** Whether the file holds footnotes, annotations, comments or images, which the lines leave out. */
  leavesOut: boolean;
}

/** The text of an RTF file. */
function rtfFileText(bytes: Uint8Array): FileText {
  const source = latin1Text(bytes);
  const { paragraphs } = readDocumentText(source);
  return {
    lines: paragraphs.map(({ content }) => textOf(content)),
    leavesOut:
      paragraphs.some(({ content }) => content.some(holdsNote)) ||
      readRtfSyntax(source).some(holdsNoteGroup),
  };
}

/** How each kind of file gives its text, by its extension. */
const READERS: Readonly<Record<string, (bytes: Uint8Array) => FileText>> = {
  '.txt': (bytes) => ({
    lines: new TextDecoder().decode(bytes).split(/\r\n|\r|\n/),
    leavesOut: false,
  }),
  '.rtf': rtfFileText,
};

/** Whether a path names a file that an include takes, by its extension. */
export const isIncludable = (file: string): boolean => path.extname(file).toLowerCase() in READERS;

/** The path that a file's address or a path as written gives. Nothing for another address. */
function writtenPath(written: string): string | undefined {
  if (!URL.canParse(written)) {
    return written;
  }
  const { protocol, pathname } = new URL(written);
  if (protocol !== FILE_URL) {
    return undefined;
  }
  try {
    return decodeURIComponent(pathname);
  } catch {
    // A `%` with no code after it, such as in `file:///100%.txt`, names no file.
    return undefined;
  }
}

/**
 * The lines of the text file that a path or a file's address names. A relative path is from the
 * folder that the project is in.
 *
 * @param input - The project, and where the files that its text names are.
 * @param written - The path or the address, as written.
 * @returns The lines. `leftOut` takes what an RTF file holds besides. Nothing for a file that is not there, which `missingImages` takes, and for one
 *   that is no `.txt` or `.rtf`.
 * @throws Error When the read of the file fails, as the files give it.
 */
export async function includedLines(
  input: ImageNaming &
    Pick<MissingImage, 'included'> & { missingImages?: MissingImage[]; leftOut?: LeftOut },
  written: string,
): Promise<string[] | undefined> {
  const at = writtenPath(written);
  const file = at === undefined ? undefined : fileAt(input, at);
  const reader = READERS[path.extname(file ?? '').toLowerCase()];
  if (file === undefined || reader === undefined) {
    return undefined;
  }
  const { reads } = imageSourceOf(input);
  const found = await foundAt(reads, file);
  if (found === undefined) {
    const { included } = input;
    input.missingImages?.push({
      path: written,
      file,
      text: true,
      included,
    });
  }
  if (!found || found.isDirectory()) {
    return undefined;
  }
  const bytes = await reads.readFile(file);
  const { lines, leavesOut } = rtfIn(file, () => reader(bytes));
  if (leavesOut) {
    input.leftOut?.add('placeholders-pages/include-file-notes', `the file "${written}"`);
  }
  return lines;
}
