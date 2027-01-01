/** The snapshots of an item that a search for some words finds, and that a replace of them changes. */
import type { BinderItem } from '../binder/binder-item.ts';
import { readDocumentText } from '../document/document.ts';
import type { IndexedTexts } from './indexed-text.ts';
import type { SearchedText, SnapshotFound } from './project-search.ts';
import type { Project } from './project.ts';
import { snapshotHeld, snapshotIndexEntries } from './snapshot-text.ts';
import type { SnapshotIndexEntry } from './snapshot-text.ts';
import { readSnapshots, snapshotText } from './snapshots.ts';
import type { Snapshot } from './snapshots.ts';

/**
 * Each snapshot of an item that matches a search by itself, as a version of the item of its own.
 * Scrivener's index of the snapshots is small plain text, so the search reads it first. The
 * snapshot's RTF is read only where its entry there matches, or where it has none, and gives the
 * text that the search lists.
 *
 * @param project - The project.
 * @param item - The item.
 * @param matching - Whether a text matches the search.
 * @param indexed - What gives a text as the search index holds it.
 * @returns Each snapshot that matches, oldest first, with its text, its parsed text, and its RTF
 *   and entry in Scrivener's index as its files hold them.
 * @throws Error When the item's snapshot index does not read, or the function cannot read a
 *   snapshot's RTF that it names.
 */
export async function matchingSnapshots(
  project: Project,
  item: BinderItem,
  matching: (texts: SearchedText[]) => boolean,
  indexed: IndexedTexts,
): Promise<SnapshotFound[]> {
  const reads = project.files.promises;
  const held = await readSnapshots(project.dir, item.id, reads);
  if (held.length === 0) {
    return [];
  }
  const entries = await snapshotIndexEntries(project.dir, item.id, reads);
  const found: SnapshotFound[] = [];
  for (const snapshot of held) {
    const entry = entries.get(snapshot.date);
    found.push(...(await snapshotMatch(project, item.id, snapshot, entry, matching, indexed)));
  }
  return found;
}

/**
 * A snapshot as a search reads it, where it matches: by its entry in Scrivener's index first, when
 * the index has one, then by its RTF, which it reads and parses once.
 */
async function snapshotMatch(
  project: Project,
  id: string,
  { title, date }: Snapshot,
  entry: SnapshotIndexEntry | undefined,
  matching: (texts: SearchedText[]) => boolean,
  indexed: IndexedTexts,
): Promise<SnapshotFound[]> {
  const snapshot = { ...(title === undefined ? {} : { title }), date };
  if (entry && !matching([{ field: 'Snapshots', snapshot, text: entry.text ?? '' }])) {
    return [];
  }
  const rtf = await snapshotText(project.dir, id, { date }, project.files.promises);
  const document = readDocumentText(rtf);
  const found: SnapshotFound = {
    field: 'Snapshots',
    snapshot,
    text: await indexed.of(document),
    document,
    held: snapshotHeld(date, rtf, entry?.source),
  };
  return matching([found]) ? [found] : [];
}
