/** A fixture project whose files are held by their paths alone, and what a call reads of them. */
import * as path from 'node:path';
import { projectDocuments } from '../src/document/document.ts';
import type { ProjectVersion } from '../src/binder/binder-compare.ts';
import { memoryFiles } from '../src/project/memory-files.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { openInMemory } from '../src/project/project.ts';
import type { FixtureFiles } from './fixture.ts';

/** Files held by their paths alone. */
export interface UnreadFiles {
  files: MemoryFiles;
  /** The path inside the project of each file that a call read, in order. */
  asked: string[];
  /** The files, by their paths inside the project, whose reads fail. */
  locked: Set<string>;
}

/** What stops the read of a file that a test locks, which names the file as a disk does. */
export const refusalOf = (file: string) => `EACCES: permission denied, open '${file}'`;

/**
 * A fixture project's files, each held by its path alone, which the first call that needs one reads.
 *
 * @param fixture - The project, whose files hold the bytes.
 */
export function unreadFiles({ dir, files: held }: FixtureFiles): UnreadFiles {
  const asked: string[] = [];
  const locked = new Set<string>();
  const files = memoryFiles([], held.all().keys(), {
    async read(file) {
      const inside = path.relative(dir, file);
      if (locked.has(inside)) {
        throw new Error(refusalOf(inside));
      }
      asked.push(inside);
      return await held.promises.readFile(file);
    },
  });
  return { files, asked, locked };
}

/** A version of a project whose files are held by their paths alone, with what calls read of it. */
export type UnreadVersion = ProjectVersion & UnreadFiles;

/**
 * Opens a fixture project whose files are held by their paths alone. `asked` starts after the open.
 *
 * @param fixture - The project, whose files hold the bytes.
 */
export async function unreadVersion(fixture: FixtureFiles): Promise<UnreadVersion> {
  const unread = unreadFiles(fixture);
  const project = await openInMemory(fixture.dir, unread.files);
  unread.asked.length = 0;
  return { project, documents: projectDocuments(project.dir, unread.files), ...unread };
}
