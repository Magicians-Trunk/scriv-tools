/**
 * git repositories made with isomorphic-git, for the tests of commands that read whole projects
 * from the disk: `propose` and `compile --check`. A test file that puts `memory-node-fs.ts` in the
 * place of `node:fs` and `node:fs/promises` holds them on the disk in memory. No test starts git.
 */
import * as fs from 'node:fs';
import { join } from 'node:path';
import { DISK_FOLDER } from './memory-node-fs.ts';

export { initRepo, stage } from '@magicians/test-utils/disk-repos';

/** A new folder on the disk in memory, by its real path. */
export const scratchFolder = (name: string): string =>
  fs.realpathSync(fs.mkdtempSync(join(DISK_FOLDER, `${name}-`)));

/**
 * A folder inside `folder` that git takes for no repository: its `.git` names no git folder, so
 * git looks no further up.
 */
export function outsideRepo(folder: string): string {
  const inside = join(folder, 'no-repo');
  fs.mkdirSync(inside, { recursive: true });
  fs.writeFileSync(join(inside, '.git'), 'gitdir: no-such-git-folder\n');
  return inside;
}
