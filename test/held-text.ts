/** A project that took in a file, with rich text in the place of the file's, for tests. */
import { itemsOf, taken } from './ingest-again.ts';
import type { Blank } from './ingested-folder.ts';
import { rtfDocument } from './rtf-builder.ts';

/** A project whose item of `a.md` holds the body of an RTF document. */
export async function holding(body: string): Promise<Blank> {
  const project = await taken({ 'a.md': 'words\n' });
  const { id } = (await itemsOf(project, 'a.md')).at(-1)!;
  const text = new TextEncoder().encode(rtfDocument(body));
  await project.files.writeAll([[`${project.dir}/Files/Data/${id}/content.rtf`, text]]);
  return project;
}
