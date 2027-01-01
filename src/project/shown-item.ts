/** What Scrivener shows when it opens a project: an item in its editor, chosen in the binder. */
import type { PlistScalar } from '../xml/plist.ts';
import type { Project } from './project.ts';
import { readProjectFiles, writeProjectFiles } from './project-files.ts';
import type { ProjectFiles } from './project-files.ts';

/** The `Settings/ui.plist` key that says which item the bookmarks follow. */
const BOOKMARKS = 'bookmarksSelectionInfo';
/** The row of an item with no bookmark chosen, as Scrivener writes it. */
const NOT_IN_A_LIST: PlistScalar = { kind: 'integer', value: '-1' };

/**
 * Makes an item the one a project opens on, with the binder's top folders open to show it. Gives
 * back the files it wrote. It is the only item selected, open in the first editor and in its
 * history, last opened, and the one the bookmarks follow.
 *
 * @param project - The project's binder and folder, and where its files are.
 * @param id - The item's ID.
 * @returns The path of each file that it wrote, once written: first on the file system the
 *   project came from, then in its files.
 * @throws Error When the project keeps no window state: no binder or first editor's history in
 *   `Settings/ui-common.xml`, or no `Settings/ui.plist`.
 * @throws {@link UnsupportedError} When a file it changes holds what the library does not know.
 */
export async function showItem(
  { binder, dir, files, fileSystem }: Pick<Project, 'binder' | 'dir' | 'files' | 'fileSystem'>,
  id: string,
): Promise<string[]> {
  return writeProjectFiles(dir, await shownFiles(binder, dir, files, id), files, fileSystem);
}

/** The project's other files, with the item as the one the project opens on. */
async function shownFiles(
  binder: Project['binder'],
  dir: string,
  files: Project['files'],
  id: string,
): Promise<ProjectFiles> {
  const held = await readProjectFiles(dir, files);
  const { uiState, uiPlist } = held;
  const view = uiState?.editors?.editor1?.view;
  if (!uiState?.binder || !view?.navigationHistory || !(uiPlist instanceof Map)) {
    throw new Error(`${dir} keeps no window state.`);
  }
  uiState.binder.expandedItems = binder
    .filter(({ children }) => children.length > 0)
    .map((item) => item.id);
  uiState.binder.selection = [id];
  view.content = [id];
  for (const entry of view.navigationHistory.items) {
    entry.items = [id];
  }
  held.recents = [id];
  uiPlist.set(BOOKMARKS, new Map([[id, new Map([['Row', NOT_IN_A_LIST]])]]));
  return held;
}
