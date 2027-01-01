/**
 * The check that a command which compares files with a compile takes the same compile format and file
 * type as the compile that wrote them. The project keeps both choices, and a commit can hold others.
 */
import * as path from 'pathe';
import { listFormats } from '../compile/compile-format.ts';
import { lastUsedFormat } from '../compile/format-request.ts';
import type { FormatRequest } from '../compile/format-request.ts';
import { usualFileType } from '../compile/file-type.ts';
import { committedProject, filesBeside } from '../git/committed-project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { NoRepositoryError, ProjectNotFoundError } from '../project/project-path.ts';
import type { ReadProject } from '../project/open-project.ts';
import { withHome } from './opened.ts';
import {
  filesOfChoice,
  stopOnFilesOfOtherChoice,
  stopOnOtherChoice,
} from '../compile/other-choice.ts';
import type { OrderReader } from '../compile/order-reader.ts';

/** A project as git last committed it, or none where no repository or commit holds it. */
async function lastCommitted(
  { dir, fileSystem }: ReadProject,
  beside: readonly string[],
): Promise<ReadProject | undefined> {
  try {
    // Git holds no file outside the project, so its compile reads the images there as they are now.
    return { ...withHome(await committedProject(dir, beside)), fileSystem };
  } catch (error) {
    if (error instanceof NoRepositoryError || error instanceof ProjectNotFoundError) {
      return undefined;
    }
    throw error;
  }
}

/** The files that an ingest reads, in the folder that the project compiles to. */
interface IngestedFiles {
  /** The full path of the file or the folder that the command line gives. */
  source: string;
  /** The full path of the folder that the files are in. */
  root: string;
  /** Each file, by its path in the folder. */
  files: readonly string[];
}

/**
 * Stops an ingest where the last commit has another compile format or file type than the project now,
 * as `stopOnOtherChoice` does, or where another choice wrote the files, as `stopOnFilesOfOtherChoice`
 * does. The ingest compares each file with the compile of the project as it is now. It stops on nothing
 * where git holds no commit of the project, or where the commit chose no format.
 *
 * @param project - The project as it is now.
 * @param read - Its model.
 * @param asked - What the command line gives.
 * @param order - Where the order of the compile comes from.
 * @param ingested - The files that the ingest reads.
 * @throws OtherChoiceError Which names both choices.
 */
export async function stopOnCommittedChoice(
  project: ReadProject,
  { format: now }: Pick<ScrivenerModel, 'format'>,
  asked: FormatRequest,
  order: OrderReader,
  { source, root, files }: IngestedFiles,
): Promise<void> {
  const last = await lastCommitted(project, order.files);
  if (last === undefined) {
    return;
  }
  const id = asked.format === undefined ? lastUsedFormat(last, asked.fileType)?.id : now.id;
  const found = (await listFormats(last)).find((format) => format.id === id);
  if (found === undefined) {
    return;
  }
  const fileType =
    asked.fileType ?? usualFileType(found.model, last.compileSettings?.currentFileType);
  stopOnOtherChoice(now, { ...found, fileType }, asked);
  const read = new Set(files.map((file) => path.join(root, file)));
  const held = await filesBeside(project.dir, source);
  if (![...held.stamps().keys()].some((file) => read.has(file))) {
    return;
  }
  const compile = {
    last,
    order,
    output: root,
    options: {},
    compares: (file: string) => read.has(file),
  };
  const texts = await filesOfChoice(compile, { format: found.file, fileType });
  if (texts !== undefined) {
    await stopOnFilesOfOtherChoice(compile, now, texts);
  }
}
