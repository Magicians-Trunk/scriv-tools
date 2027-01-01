/** The mark that a project gives to the linked footnotes in its text. */
import * as path from 'pathe';
import { readXmlAsync } from '../xml/xml.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { isThere } from './file-reads.ts';
import { PREFERENCES } from './project-files.ts';
import type { Project } from './project.ts';
import { preferencesFile } from './project-settings.ts';

/**
 * The mark of a project's linked footnotes, from Use footnote marker in its settings.
 *
 * @param project - The project, whose folder holds its preferences.
 * @returns The mark, or nothing when the project uses none.
 * @throws Error When the read of the preferences fails, which names the file.
 */
export async function readFootnoteMarker({
  dir,
  files,
}: Pick<Project, 'dir' | 'files'>): Promise<string | undefined> {
  const file = path.join(dir, PREFERENCES);
  const reads = files.promises;
  if (!(await isThere(reads, file))) {
    return undefined;
  }
  const held = preferencesFile.read(
    await readXmlAsync(file, preferencesFile.name, reads),
    newUnread(),
  );
  const { useMarker, marker } = held.footnoteMarker ?? {};
  return useMarker && marker ? marker : undefined;
}
