/**
 * The files that a compile takes from outside the project. The text of a project can name any file of
 * the computer, as an image or a text file of `<$include>`. A file of the project can also be a link to
 * one, since a clone or an archive can hold a link in place of any file.
 */
import * as path from 'pathe';
import { imageSourceOf } from '../document/image-source.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { isOutside } from '../project/files.ts';
import type { Project } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { RepeatedCompile } from './compile-context.ts';

/** The project's own files that are links out of it, each with where it leads. */
const leavingLinks = ({ dir, files }: Pick<Project, 'dir' | 'files'>) =>
  [...files.leavingLinks()].filter(([file]) => !isOutside(dir, file));

/**
 * Stops on a file of the project that is a link out of it, where the options refuse files from outside.
 * It stops on each such link, also one that the text does not use, before the read of any.
 *
 * @param project - The project.
 * @param options - Whether the options refuse files from outside the project.
 * @throws {@link UnsupportedError} On the first such link.
 */
export function refuseLeavingLinks(
  project: Pick<Project, 'dir' | 'files'>,
  { refusesOutsideFiles }: Pick<RepeatedCompile, 'refusesOutsideFiles'>,
): void {
  const [leaving] = refusesOutsideFiles ? leavingLinks(project) : [];
  if (leaving !== undefined) {
    const [file, to] = leaving;
    throw new UnsupportedError(
      `${file}, a link that leads out of the project to ${to}`,
      'Put the file itself in place of the link, or allow the files from outside the project',
    );
  }
}

/**
 * Notes each file that a compile takes from outside the project, or stops on one where the options
 * refuse them. It stops on a path before it looks whether a file is there.
 */
export function notedOutside(model: ScrivenerModel, options: RepeatedCompile): ScrivenerModel {
  refuseLeavingLinks(model.project, options);
  const { refusesOutsideFiles } = options;
  const source = imageSourceOf(model);
  const project = path.join(source.folder, path.basename(model.project.dir));
  const taken = new Set<string>();
  const stat: typeof source.reads.stat = async (file) => {
    const isFromOutside = isOutside(project, file);
    if (isFromOutside && refusesOutsideFiles) {
      throw new UnsupportedError(
        `the file ${file}, from outside the project`,
        'Import the file into the project, or allow the files from outside it',
      );
    }
    const found = await source.reads.stat(file);
    if (isFromOutside && !found.isDirectory()) {
      taken.add(file);
    }
    return found;
  };
  const reads = { stat, readFile: source.reads.readFile.bind(source.reads) };
  return { ...model, imageSource: { ...source, reads, taken } };
}

/**
 * Warns the caller of the files that a compile took from outside the project, once for all of them, and
 * of the project's own files that are links out of it.
 */
export function warnOfOutside(
  { imageSource, project }: Pick<ScrivenerModel, 'imageSource' | 'project'>,
  { onWarning }: Pick<RepeatedCompile, 'onWarning'>,
): void {
  const taken = [...(imageSource?.taken ?? [])];
  if (taken.length > 0) {
    onWarning?.({
      message: `The compile took files from outside the project: ${taken.join(', ')}.`,
      outsideFiles: taken,
    });
  }
  const leaving = leavingLinks(project);
  if (leaving.length > 0) {
    const links = leaving.map(([file, to]) => `${file} leads to ${to}`).join(', ');
    const what = leaving.length > 1 ? 'links to files' : 'a link to a file';
    onWarning?.({
      message: `The project holds ${what} outside it: ${links}.`,
      outsideFiles: leaving.map(([, to]) => to),
    });
  }
}
