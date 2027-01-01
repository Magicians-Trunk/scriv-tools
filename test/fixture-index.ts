/** The search index of a fixture project: an entry for each document, as a save writes one. */
import { projectDocuments } from '../src/document/document.ts';
import { flatten } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { textBytes } from '../src/project/files.ts';
import { commentsAsIndexed, textAsIndexed } from '../src/project/indexed-text.ts';
import { SEARCH_INDEX, searchIndexFile } from '../src/project/search-index.ts';
import type { SearchEntry } from '../src/project/search-index.ts';
import { writeXml } from '../src/xml/xml-write.ts';

/** The top folders of a project, which the index leaves out. */
const LEFT_OUT = new Set(['DraftFolder', 'ResearchFolder', 'TrashFolder']);

/** Each image that a fixture's text links to is there. */
const isThere = () => true;

/**
 * Puts the search index of a project among its files.
 *
 * @param project - The project, as read.
 * @param files - Its files, by their paths inside it.
 */
export async function putSearchIndex(
  { binder, dir, files: held }: Project,
  files: Map<string, Uint8Array>,
): Promise<void> {
  const documents = projectDocuments(dir, held);
  const entries: SearchEntry[] = [];
  for (const { id, type, title } of flatten(binder).filter((item) => !LEFT_OUT.has(item.type))) {
    const content = type === 'PDF' ? undefined : await documents.promises.text(id);
    const notes = await documents.promises.text(id, 'notes');
    const synopsis = await documents.promises.synopsis(id);
    const text = content && textAsIndexed(content, isThere);
    const notesText = notes && textAsIndexed(notes, isThere);
    const comments = content && commentsAsIndexed(content, isThere);
    entries.push({
      id,
      ...(title === undefined ? {} : { title }),
      ...(synopsis ? { synopsis } : {}),
      ...(text ? { text } : {}),
      ...(notesText ? { notes: notesText } : {}),
      ...(comments ? { comments } : {}),
    });
  }
  const index = searchIndexFile.write({ version: '1.0', documents: entries });
  files.set(SEARCH_INDEX, textBytes(writeXml(index)));
}
