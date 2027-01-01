/**
 * Whether a project's binder shows each item's label colour: Scrivener's View > Use Label Color In
 * > Binder, which each project keeps for itself in `Settings/ui-common.xml`. The library reads and
 * writes only that file, so another file that the project holds cannot stop it.
 */
import type { Project } from './project.ts';
import { changeUiState, readUiState, turned } from './window-state.ts';

/**
 * Whether the project's binder shows label colours.
 *
 * @param project - Where the project's files are.
 * @returns What the project keeps, or `undefined` when it keeps no window state to say.
 * @throws Error What stopped the read of the file, as the project's files give it.
 */
export const showsLabelColoursInBinder = async (project: Pick<Project, 'dir' | 'files'>) =>
  (await readUiState(project)).held?.labels?.binder?.on;

/**
 * Turns label colours in the project's binder on or off. Gives back the files it wrote. It waits for
 * a save of the project under way, and for another change to the project's window state.
 *
 * @param project - Where the project's files are.
 * @param on - Whether the binder shows label colours.
 * @returns The path of each file that it wrote, or none when the project is so already.
 * @throws Error When the project keeps no binder label colours in `Settings/ui-common.xml`.
 * @throws {@link UnsupportedError} When that file holds what the library does not know.
 */
export const setShowsLabelColoursInBinder = (
  project: Pick<Project, 'dir' | 'files'>,
  on: boolean,
): Promise<string[]> =>
  changeUiState(project, ({ labels }) => labels?.binder && turned(labels.binder, 'on', on));
