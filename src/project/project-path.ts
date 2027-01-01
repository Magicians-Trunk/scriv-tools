/** The errors of a path that a command or a call takes for a project. */
import * as path from 'pathe';
import type { FileReads } from './file-reads.ts';
import { isProjectFolder } from './project-names.ts';

/** A project path that is not there: no `.scriv` folder, or `.scrivx` file, at it. */
export class ProjectNotFoundError extends Error {}

/** A project that is not in the last commit of its git repository, or whose repository has no commit. */
export class NotCommittedError extends ProjectNotFoundError {}

/** A project path in no git repository, so it has no last commit to read. */
export class NoRepositoryError extends Error {
  /** The folder that no repository holds. */
  readonly folder: string;

  constructor(folder: string) {
    super(`${folder} is in no git repository, so it has no last commit.`);
    this.folder = folder;
  }
}

/** The error of a folder that is no project, which names each `.scriv` folder at its top. */
export async function noProjectError(folder: string, reads: FileReads): Promise<Error> {
  const projects: string[] = [];
  for (const name of (await reads.readdir(folder)).filter(isProjectFolder).toSorted()) {
    const at = path.join(folder, name);
    if ((await reads.stat(at)).isDirectory()) {
      projects.push(at);
    }
  }
  const give =
    projects.length === 0
      ? 'Give the .scriv folder of a project.'
      : `Give a .scriv folder in it: ${projects.join(', ')}.`;
  return new Error(`${folder} is not a Scrivener project, since it holds no .scrivx file. ${give}`);
}
