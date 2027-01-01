/**
 * A compile format's name, and the file in the project that the name goes to. Two formats never
 * share a name or a file, in any case.
 */
import { listFormats, projectFormatFile } from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { EditError, isBlank } from '../edit/edit-pieces.ts';
import { inAnyCase } from '../project/in-any-case.ts';
import type { Project } from '../project/project.ts';

/** A name that a format cannot take: none, or another format's name or file in any case. */
export class FormatNameError extends EditError {
  constructor(message: string) {
    super(message);
    this.name = 'FormatNameError';
  }
}

/**
 * The file a format of that name goes to. It stops with a {@link FormatNameError} on a name that
 * {@link formatNameProblem} refuses.
 */
export function refuseFormatName(project: Project, name: string, others: FoundFormat[]): string {
  const problem = formatNameProblem(project, name, others);
  if (problem !== undefined) {
    throw new FormatNameError(problem);
  }
  return projectFormatFile(project, name);
}

/**
 * Why a format cannot take a name, when it cannot: no name, which would write a hidden file, or
 * another format's name or file in any case, since a disk that ignores case holds the two as one.
 */
export function formatNameProblem(
  project: Project,
  name: string,
  others: FoundFormat[],
): string | undefined {
  if (isBlank(name)) {
    return 'A format needs a name.';
  }
  if (sharesFormatName(project, name, others)) {
    return `The project already has a format "${name}".`;
  }
  return undefined;
}

/**
 * Whether one of `others` has a name, or the file that name goes to, in any case, since a disk
 * that ignores case holds the two as one file.
 */
export function sharesFormatName(project: Project, name: string, others: FoundFormat[]): boolean {
  const file = projectFormatFile(project, name);
  return others.some((held) => inAnyCase(held.name, name) || inAnyCase(held.file, file));
}

/**
 * Gives a format a new name, and with it the file of that name: `saveProject` writes that one and
 * removes the file it came from. No name, or one another format has, stops it.
 */
export async function renameFormat(
  project: Project,
  found: FoundFormat,
  name: string,
): Promise<void> {
  const readFrom = found.renamedFrom ?? found.file;
  const others = (await listFormats(project)).filter((held) => held.file !== readFrom);
  const file = refuseFormatName(project, name, others);
  found.model.name = name;
  found.name = name;
  found.file = file;
  if (file === readFrom) {
    delete found.renamedFrom;
  } else {
    found.renamedFrom = readFrom;
  }
}
