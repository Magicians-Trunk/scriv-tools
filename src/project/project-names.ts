/**
 * How a project's file and folder are named: the `.scrivx` file, and the `.scriv` folder around it.
 * These rules read no file.
 */
import * as path from 'pathe';

/**
 * Whether a file is a project's own: its `.scrivx`.
 *
 * @param name - The file's name or path.
 * @returns Whether it ends in `.scrivx`.
 */
export const isProjectFile = (name: string) => path.extname(name) === '.scrivx';

/**
 * Whether a folder is a project: a `.scriv`.
 *
 * @param name - The folder's name or path.
 * @returns Whether it ends in `.scriv`.
 */
export const isProjectFolder = (name: string) => path.extname(name) === '.scriv';
