/**
 * What a project checks and changes as you type, which each project keeps for itself in
 * `Settings/ui-common.xml`: Scrivener's Edit > Spelling and Grammar > Check Spelling While Typing,
 * and its smart quotes and smart dashes. The library reads and writes only that file, so another
 * file that the project holds cannot stop it.
 */
import type { Project } from './project.ts';
import { changeUiState, readUiState, turned } from './window-state.ts';

/** What a project can change as you type: straight quotes to curly ones, and hyphens to dashes. */
export type Substitution = 'smartQuotes' | 'smartDashes';

/** Each of what the project keeps of text checking: spelling as you type, or a substitution. */
export type TextCheck = 'spelling' | Substitution;

/**
 * Whether the project makes a text check as you type.
 *
 * @param project - Where the project's files are.
 * @param check - Spelling, smart quotes or smart dashes.
 * @returns What the project keeps, or `undefined` when it keeps no window state to say.
 * @throws Error What stopped the read of the file, as the project's files give it.
 */
export const textCheckOf = async (project: Pick<Project, 'dir' | 'files'>, check: TextCheck) =>
  (await readUiState(project)).held?.text?.textChecking?.[check];

/**
 * Turns a text check as you type on or off in the project. Gives back the files it wrote. It waits
 * for a save of the project under way, and for another change to the project's window state.
 *
 * @param project - Where the project's files are.
 * @param check - Spelling, smart quotes or smart dashes.
 * @param on - Whether the project makes it.
 * @returns The path of each file that it wrote, or none when the project is so already.
 * @throws Error When the project keeps no text checking in `Settings/ui-common.xml`.
 * @throws {@link UnsupportedError} When that file holds what the library does not know.
 */
export const setTextCheck = (
  project: Pick<Project, 'dir' | 'files'>,
  check: TextCheck,
  on: boolean,
): Promise<string[]> =>
  changeUiState(project, ({ text }) => text?.textChecking && turned(text.textChecking, check, on));

/**
 * Whether the project checks spelling as you type.
 *
 * @param project - Where the project's files are.
 * @returns What the project keeps, or `undefined` when it keeps no window state to say.
 * @throws Error What stopped the read of the file, as the project's files give it.
 */
export const checksSpellingWhileTyping = (project: Pick<Project, 'dir' | 'files'>) =>
  textCheckOf(project, 'spelling');

/**
 * Turns the check of spelling as you type on or off in the project, as {@link setTextCheck} does.
 * Gives back the files it wrote.
 *
 * @param project - Where the project's files are.
 * @param on - Whether the project checks spelling as you type.
 * @returns The path of each file that it wrote, or none when the project is so already.
 * @throws Error When the project keeps no text checking in `Settings/ui-common.xml`.
 * @throws {@link UnsupportedError} When that file holds what the library does not know.
 */
export const setChecksSpellingWhileTyping = (
  project: Pick<Project, 'dir' | 'files'>,
  on: boolean,
) => setTextCheck(project, 'spelling', on);
