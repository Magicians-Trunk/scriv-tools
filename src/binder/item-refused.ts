/** A refusal to change an item of the binder, which names the item by the title the binder shows. */
import type { BinderItem } from './binder-item.ts';
import { projectDocuments } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { adaptiveTitleAsync, binderTitle, derivedTitle } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/**
 * A change to an item that the library refuses. Its message names an item with no title "Untitled
 * Document" or "Untitled Folder", since it reads no document. `titled` gives the title that the
 * binder shows.
 */
export class ItemRefusedError extends EditError {
  /** The item that the message names. */
  readonly item: BinderItem;
  /** What the message says of the item, after its title in quotation marks. */
  readonly why: string;

  /**
   * @param item - The item that the message names.
   * @param why - What the message says of it, after its title in quotation marks.
   * @param title - Its title. The item's own if left out.
   */
  constructor(
    item: BinderItem,
    why: string,
    title = binderTitle(item) ?? derivedTitle(item.type, '', []),
  ) {
    super(`"${title}" ${why}`);
    this.name = 'ItemRefusedError';
    this.item = item;
    this.why = why;
  }
}

/**
 * The title that the binder shows for an item, read from the project's own files.
 *
 * @param project - The project that holds the item.
 * @param item - The item.
 * @returns Its title, else the one that its synopsis or its text gives it.
 * @throws Error When the read of a document fails, which names its file.
 */
export const shownTitle = (
  { dir, files }: Pick<Project, 'dir' | 'files'>,
  item: BinderItem,
): Promise<string> => adaptiveTitleAsync(item, projectDocuments(dir, files).promises);

/**
 * What a change to a project's binder gives. A refusal of an item names it by the title that the
 * binder shows. When the read of the item's document fails, the refusal goes on as the change gave it.
 *
 * @param project - The project that the change is to.
 * @param change - Makes the change.
 * @returns What `change` gives.
 * @throws {@link ItemRefusedError} When the change refuses an item.
 * @throws Error Any other error of the change.
 */
export async function titled<T>(
  project: Pick<Project, 'dir' | 'files'>,
  change: () => T | Promise<T>,
): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (!(error instanceof ItemRefusedError)) {
      throw error;
    }
    const { item, why } = error;
    let title: string;
    try {
      title = await shownTitle(project, item);
    } catch {
      throw error;
    }
    throw new ItemRefusedError(item, why, title);
  }
}
