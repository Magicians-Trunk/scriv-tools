/** The reads of a compile, counted, so that a person sees how far it got. */
import type { ProjectDocuments } from '../document/document.ts';
import type { LookedThrough } from './looking-through.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';

/**
 * The reads of a project's documents, which say how many items in the Draft folder a compile has read
 * the text of. A compile reads an item again for some steps, and each counts once.
 *
 * @param documents - The documents.
 * @param project - The project, for its Draft folder.
 * @param onLooked - What hears how far the compile got, if anything.
 */
export function countedReads(
  documents: ProjectDocuments,
  { binder }: Pick<Project, 'binder'>,
  onLooked: LookedThrough['onLooked'],
): ProjectDocuments {
  // A compile reads no text of the Draft folder itself.
  const folders = binder.filter(({ type }) => type === 'DraftFolder');
  const draft = flatten(folders.flatMap(({ children }) => children));
  const left = new Set(draft.map(({ id }) => id));
  return {
    ...documents,
    promises: {
      ...documents.promises,
      async text(id, ...asked) {
        const read = await documents.promises.text(id, ...asked);
        if (left.delete(id)) {
          onLooked?.(draft.length - left.size, draft.length);
        }
        return read;
      },
    },
  };
}
