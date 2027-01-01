/** The home folder of the person, for the images of a project whose paths start with `~`. */
import type { Project } from './project.ts';

/** Gives the path of the person's home folder. */
export type HomeFolder = () => string;

/**
 * A project whose files give the home folder, where a compile finds an image whose path starts
 * with `~`.
 *
 * @param project - The project.
 * @param home - Gives the home folder. With none, such as in a browser, the project stays as it is.
 * @returns The project, with the same files in memory.
 */
export const homedAt = <T extends Project>(project: T, home: HomeFolder | undefined): T =>
  home === undefined ? project : { ...project, files: { ...project.files, home } };
