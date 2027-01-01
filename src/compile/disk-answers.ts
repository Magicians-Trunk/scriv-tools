/**
 * Whether the disks of the files that a compile reads outside its project answer. A read of a share
 * that stopped answering can last for good, so the compile asks each disk first.
 */
import type { FileReads } from '../project/file-reads.ts';

/**
 * How long a compile waits for the disk of one file outside the project, in seconds. A disk that
 * sleeps can take some seconds to start, and such a compile still works.
 */
export const ANSWER_SECONDS = 30;

/** The same time in milliseconds, as a timer takes it. */
export const ANSWER_LIMIT = ANSWER_SECONDS * 1000;

/**
 * Asks the disk of each file for an answer, one file after another. Any answer counts, also that no
 * file is there or that it can't be read.
 *
 * @param files - The files' paths.
 * @param limit - How long to wait for the answer of each one, in milliseconds.
 * @returns The first file whose disk gives no answer in time, or none. It asks for no file after it.
 */
export type AsksDisks = (files: readonly string[], limit: number) => Promise<string | undefined>;

/** What stops a compile that reads a file whose disk gives no answer. */
export class NoAnswerError extends Error {
  /** The path of the file. */
  readonly file: string;

  /** @param file - The path of the file. */
  constructor(file: string) {
    super(
      `The disk of ${file} gave no answer in ${ANSWER_SECONDS} seconds. Connect the disk or change the link, then compile again.`,
    );
    this.name = 'NoAnswerError';
    this.file = file;
  }
}

/**
 * Asks by a look at each file through a file system. A look of Node.js that never ends keeps its
 * process alive.
 *
 * @param reads - The file system to look at.
 */
export const asksThrough =
  (reads: Pick<FileReads, 'stat'>): AsksDisks =>
  async (files, limit) => {
    for (const file of files) {
      const over = Promise.withResolvers<boolean>();
      const timer = setTimeout(over.resolve, limit, false);
      const look = reads.stat(file).then(
        () => true,
        () => true,
      );
      const answered = await Promise.race([look, over.promise]);
      clearTimeout(timer);
      if (!answered) {
        return file;
      }
    }
    return undefined;
  };
