/**
 * The names of the files that a write puts beside a project's `.scriv`, in the folder that holds
 * it, since nothing of ours goes inside a `.scriv`.
 */
import * as path from 'pathe';

/**
 * The name of a file beside a project's `.scriv`: the name of the `.scriv` folder, a dot, then the
 * file's own part, such as `Docs.scriv.<id>.scriv-tools-writing`.
 *
 * @param project - The project's `.scriv` folder.
 * @param own - The file's own part of the name.
 * @returns The name, for a file in the folder that holds the project.
 */
export const nameBeside = (project: string, own: string): string =>
  `${path.basename(project)}.${own}`;

/**
 * Whether a name in the folder that holds a project is one that {@link nameBeside} gives for it,
 * with an own part that ends in `end`.
 *
 * @param project - The project's `.scriv` folder.
 * @param name - The name in the folder that holds it.
 * @param end - What the name ends in, such as `.scriv-tools-writing`.
 */
export const isNameBeside = (project: string, name: string, end: string): boolean =>
  name.startsWith(nameBeside(project, '')) && name.endsWith(end);
