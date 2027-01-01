/** The read of a project's window state, `Settings/ui-common.xml`, and each change to it. */
import * as path from 'pathe';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { xmlOf } from '../xml/xml.ts';
import { bytesIfThere } from './file-reads.ts';
import { textBytes } from './files.ts';
import type { Project } from './project.ts';
import { inTurn } from './turns.ts';
import { uiStateFile } from './ui-state.ts';
import { refuseUnknown } from './unsupported.ts';

/** Where in the project its window state is. */
const UI_STATE = 'Settings/ui-common.xml';

/**
 * The window state the project keeps, with what it holds that its model does not.
 *
 * @throws Error What stopped the read of the file, as the project's files give it.
 */
export async function readUiState({ dir, files }: Pick<Project, 'dir' | 'files'>) {
  const file = path.join(dir, UI_STATE);
  const unread = newUnread();
  const bytes = await bytesIfThere(files.promises, file);
  const held = bytes
    ? uiStateFile.read(
        xmlOf(file, bytes, uiStateFile.name, { order: uiStateFile.ordered, unread }),
        unread,
      )
    : undefined;
  return { file, unread, held };
}

/**
 * Changes the window state that a project keeps, where it is not so already. It waits for a save of
 * the project under way, and for another change to its window state, so that neither writes over
 * the other.
 *
 * @param project - Where the project's files are.
 * @param change - Makes the change in what the file holds. It gives false where there is nothing to
 *   change, and nothing where the window state has no place for it.
 * @returns The path of each file that it wrote, or none when the project is so already.
 * @throws Error When the project keeps no window state with a place for the change.
 * @throws {@link UnsupportedError} When the file holds what the library does not know.
 */
export function changeUiState(
  project: Pick<Project, 'dir' | 'files'>,
  change: (held: UiState) => boolean | undefined,
): Promise<string[]> {
  return inTurn(project.dir, () => changeNow(project, change));
}

/**
 * Turns a setting of the window state on or off.
 *
 * @returns Whether it was not so already.
 */
export function turned<Key extends string>(
  held: Record<Key, boolean | undefined>,
  key: Key,
  isOn: boolean,
): boolean {
  const changes = held[key] !== isOn;
  held[key] = isOn;
  return changes;
}

/** What the window state's file holds. */
type UiState = ReturnType<typeof uiStateFile.read>;

/** Changes the window state in its turn: what {@link changeUiState} does. */
async function changeNow(
  project: Pick<Project, 'dir' | 'files'>,
  change: (held: UiState) => boolean | undefined,
): Promise<string[]> {
  const { file, unread, held } = await readUiState(project);
  const changed = held && change(held);
  if (!held || changed === undefined) {
    throw new Error(`${project.dir} keeps no window state.`);
  }
  if (!changed) {
    return [];
  }
  refuseUnknown(UI_STATE, unread);
  await project.files.writeAll([[file, textBytes(writeXml(uiStateFile.write(held)))]]);
  return [file];
}
