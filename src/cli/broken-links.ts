/** The links in a folder of Markdown files that lead to no file, which no ingest can read. */
import type { FileReads } from '../project/file-reads.ts';
import { isThere } from '../project/file-reads.ts';

/** The files that an ingest finds in a folder. */
interface FoundLinks {
  /** Each one that it can read. */
  files: string[];
  /** Each one that is a link to a file that is not there. */
  broken: string[];
}

/** Parts the files that a listing of a folder found by whether each leads to a file. */
export async function withoutBrokenLinks(
  reads: Pick<FileReads, 'stat'>,
  listed: readonly string[],
  fullPath: (file: string) => string,
): Promise<FoundLinks> {
  const found: FoundLinks = { files: [], broken: [] };
  for (const file of listed) {
    ((await isThere(reads, fullPath(file))) ? found.files : found.broken).push(file);
  }
  return found;
}

/** What the command says of a link to a file that is not there. */
export const brokenLinkLine = (file: string): string =>
  `${file}: the file stays out, since it is a link to a file that is not there.`;
