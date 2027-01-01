/**
 * The Markdown files that the ingest, the classification and the compile take: their extensions, the
 * files of a folder, and the read of one.
 */
import * as path from 'pathe';
import { isFolderThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import { onlyUtf8 } from '../project/files.ts';

/** The extension of a Markdown file. */
export const MARKDOWN = '.md';

/** The extension of an MDX file: Markdown with JSX in it. */
const MDX = '.mdx';

/**
 * The extensions of the files that the ingest and the classification take, and that a TargetFile
 * names: Markdown, and MDX.
 */
const MARKDOWN_FILES: ReadonlySet<string> = new Set([MARKDOWN, MDX]);

/** Whether a name or a path is that of a Markdown or MDX file, by its extension in any case. */
export const isMarkdownFile = (file: string): boolean =>
  MARKDOWN_FILES.has(path.extname(file).toLowerCase());

/** Whether a name or a path is that of an MDX file, by its extension in any case. */
export const isMdxFile = (file: string): boolean => path.extname(file).toLowerCase() === MDX;

/** The character that a file may start with to say that it is UTF-8. */
const BYTE_ORDER_MARK = /^\uFEFF/;

/** The line end of a file from Windows. */
const WINDOWS_LINE_END = /\r\n/g;

/**
 * A Markdown file's text as the compile writes text: each line ends with a line feed alone, and no
 * byte-order mark starts it. The ingest and the classification read each file through this, so each
 * place in a file is a place in this text.
 */
export const markdownText = (text: string): string =>
  text.replace(BYTE_ORDER_MARK, '').replaceAll(WINDOWS_LINE_END, '\n');

/** What the review says of a file that starts with a byte-order mark. */
export const BYTE_ORDER_LEFT = 'The file starts with a byte-order mark. The compile writes none.';

/** What the review says of a file with the line ends of Windows. */
export const LINE_ENDS_LEFT = 'The file has CR LF line breaks. The compile writes each as LF.';

/**
 * What `markdownText` leaves out of a file, in words for the review.
 *
 * @param text - The file's text, as the disk holds it.
 */
export const leftByText = (text: string): string[] => [
  ...(BYTE_ORDER_MARK.test(text) ? [BYTE_ORDER_LEFT] : []),
  ...(text.includes('\r\n') ? [LINE_ENDS_LEFT] : []),
];

/**
 * Reads a Markdown file as `markdownText` gives it.
 *
 * @throws Error When the read fails, as the files give it, or when the file is not in UTF-8.
 */
export const readMarkdown = async (reads: FileReads, file: string): Promise<string> =>
  markdownText(onlyUtf8(file, await reads.readFile(file)));

/**
 * The folder that the paths of an ingest's files start from: `folder`, where the caller names one, or
 * the source. For a source that is one file, it is the folder that holds it.
 */
export const pathsFrom = async (
  reads: FileReads,
  source: string,
  folder: string | undefined,
): Promise<string> =>
  folder ?? ((await isFolderThere(reads, source)) ? source : path.dirname(source));

/** Every Markdown file under a folder, or the file itself, in name order. */
export async function markdownFiles(reads: FileReads, source: string): Promise<string[]> {
  if (!(await isFolderThere(reads, source))) {
    return [source];
  }
  const found: string[] = [];
  for (const name of (await reads.readdir(source)).toSorted((a, b) => a.localeCompare(b))) {
    const file = path.join(source, name);
    if (await isFolderThere(reads, file)) {
      found.push(...(await markdownFiles(reads, file)));
    } else if (isMarkdownFile(name)) {
      found.push(file);
    }
  }
  return found;
}

/** A Markdown file that no read takes in, since it is not in UTF-8. */
export interface UnreadFile {
  /** The path of the file from the folder. */
  file: string;
  /** Why its bytes are not UTF-8, as the end of a sentence. */
  why: string;
}
