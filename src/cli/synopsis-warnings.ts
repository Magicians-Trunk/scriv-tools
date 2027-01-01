/** What a command that reads items says of a synopsis whose bytes are not UTF-8. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { ProjectDocuments } from '../document/document.ts';
import type { Project } from '../project/project.ts';
import { adaptiveTitleAsync } from '../project/project.ts';
import { synopsisNotUtf8 } from '../project/synopsis-bytes.ts';
import { NOT_UTF8 } from '../xml/xml.ts';

/** Warns on stderr of each item whose synopsis file holds bytes that are not UTF-8. */
export async function warnOfSynopses(
  project: Pick<Project, 'dir' | 'files'>,
  documents: Pick<ProjectDocuments, 'promises'>,
  items: readonly BinderItem[],
): Promise<void> {
  for (const item of items) {
    const file = await synopsisNotUtf8(project, item.id);
    if (file !== undefined) {
      const title = await adaptiveTitleAsync(item, documents.promises);
      process.stderr.write(
        `The synopsis of "${title}" (${item.id}) holds ${NOT_UTF8}, in ${file}. scriv-tools does not write over that file. Save the file in UTF-8.\n`,
      );
    }
  }
}
