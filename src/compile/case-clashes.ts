/** The files of a compile to many files whose names a disk can take for one. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { adaptiveTitleAsync } from '../project/project.ts';
import type { CompiledFile } from './compile-files.ts';
import { diskName } from './disk-name.ts';

/** The names of a group's files, which tell one group from another. */
const namesOf = (group: CompiledFile[]) => group.map(({ name }) => name).join('\n');

/**
 * The groups of files whose names differ only by letter case or by the form of an accented letter, in
 * the file's own name or in a folder of its path (see: `diskName`). Some disks write each group as one
 * file, or into one folder. On any other disk, a link in the other spelling then does not reach it. A
 * group holds the first file of each spelling.
 */
export function caseClashes(files: CompiledFile[]): CompiledFile[][] {
  const spelled = new Map<string, Map<string, CompiledFile>>();
  for (const file of files) {
    const parts = file.name.split('/');
    for (const [at, part] of parts.entries()) {
      const place = diskName(parts.slice(0, at + 1).join('/'));
      const spellings = spelled.get(place) ?? new Map<string, CompiledFile>();
      if (!spellings.has(part)) {
        spellings.set(part, file);
      }
      spelled.set(place, spellings);
    }
  }
  const groups = [...spelled.values()]
    .filter((spellings) => spellings.size > 1)
    .map((spellings) => [...spellings.values()]);
  return [...new Map(groups.map((group) => [namesOf(group), group])).values()];
}

/** The title of each item, as the binder shows it. */
export async function titlesOf(items: BinderItem[], documents: DocumentReads): Promise<string[]> {
  const titles: string[] = [];
  for (const item of items) {
    titles.push(await adaptiveTitleAsync(item, documents));
  }
  return titles;
}

const listed = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Why the compile writes nothing while files' names clash: each group's names, and the items each
 * holds.
 */
export async function caseClashReason(
  clashes: CompiledFile[][],
  documents: DocumentReads,
): Promise<string> {
  const groups: string[] = [];
  for (const clash of clashes) {
    const named: string[] = [];
    for (const { name, items } of clash) {
      named.push(`"${name}" (${(await titlesOf(items, documents)).join(', ')})`);
    }
    groups.push(listed.format(named));
  }
  return `scriv-tools writes nothing while file names differ only by letter case or by the form of an accented letter, because a disk can take them for one file: ${groups.join('; ')}.`;
}
