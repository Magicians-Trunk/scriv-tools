/** The new pictures that a command takes from outside the project. */
import { refuseLeavingLinks } from '../compile/outside-files.ts';
import { compileOptionsSchema } from '../compile/compile.ts';
import type { Project } from '../project/project.ts';
import { selected } from './selected.ts';

/** The option of a command that puts new pictures in the project. */
export const outsidePicturesArg = {
  'refuse-outside-files': {
    type: 'boolean',
    description:
      'Stop on a new picture outside the project, and on a file of the project that is a link out of it. Without it, the command takes the picture, and names it on stderr.',
  },
} as const;

/** The input of the option in {@link outsidePicturesArg}. */
export const outsidePicturesInput = {
  'refuse-outside-files': compileOptionsSchema.shape.refusesOutsideFiles,
};

/** The project and the selector of a command, as `selected` gives them, by the option of its input. */
export async function selectedWithPictures(
  input: Parameters<typeof selected>[0] & { 'refuse-outside-files'?: boolean | undefined },
): ReturnType<typeof selected> {
  const options = { refusesOutsideFiles: input['refuse-outside-files'] };
  const read = await selected(input, options);
  refuseLeavingLinks(read.project, options);
  return read;
}

/** The warning that names each file outside the project that the edits of a command read. */
export function outsidePictures(...projects: readonly Pick<Project, 'files'>[]): string[] {
  const taken = new Set(projects.flatMap(({ files }) => [...(files.origin?.outside?.taken ?? [])]));
  return taken.size === 0
    ? []
    : [`The command read files from outside the project: ${[...taken].join(', ')}.`];
}
