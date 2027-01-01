/** The synopsis of an item, and the title that it can give, as a compile puts them in. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync, binderTitle } from '../project/project.ts';
import { synopsisNotUtf8, synopsisStop, UNREAD_BYTES } from '../project/synopsis-bytes.ts';

/** What a compile reads a synopsis from: the project's files, and its documents as they are now. */
type SynopsisInput = Pick<ScrivenerModel, 'project' | 'documents'>;

/** Text that comes from an item's synopsis. It stops where the file holds bytes that it lacks. */
async function wholeText({ project }: SynopsisInput, id: string, text: string): Promise<string> {
  const file = text.includes(UNREAD_BYTES) ? await synopsisNotUtf8(project, id) : undefined;
  if (file !== undefined) {
    throw synopsisStop(file);
  }
  return text;
}

/**
 * An item's synopsis, for a compile to put in.
 *
 * @param input - The compile's project and documents.
 * @param item - The item.
 * @returns The synopsis. Empty when the item has none.
 * @throws UnsupportedError When its file holds bytes that are not UTF-8.
 */
export const compiledSynopsis = async (
  input: SynopsisInput,
  { id }: Pick<BinderItem, 'id'>,
): Promise<string> => await wholeText(input, id, await input.documents.promises.synopsis(id));

/**
 * The title Scrivener shows for an item, for a compile to put in. With no title in the binder, it
 * can be the first line of the synopsis.
 *
 * @param input - The compile's project and documents.
 * @param item - The item.
 * @returns The title.
 * @throws UnsupportedError When it comes from a synopsis whose file holds bytes that are not UTF-8.
 */
export async function compiledTitle(input: SynopsisInput, item: BinderItem): Promise<string> {
  const title = await adaptiveTitleAsync(item, input.documents.promises);
  return binderTitle(item) === undefined ? await wholeText(input, item.id, title) : title;
}
