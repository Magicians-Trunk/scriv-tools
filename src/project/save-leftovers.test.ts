import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { withOwn } from '../../test/held-calls.ts';
import { findItem, indexBinder, openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { LeftoverWritesError, WRITING } from './sitting-files.ts';
import { setItem } from '../binder/binder-edit.ts';

/**
 * A project in memory, with files that two writes cut short left beside it. Beside them are a
 * file of the same name inside the project, and a leftover of another project, which are not its.
 */
async function leftBehind() {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  const leftovers = [`${dir}.1a2b${WRITING}`, `${dir}.0f1e${WRITING}`];
  const others = [
    path.join(dir, 'Files', `styles.xml${WRITING}`),
    path.join(path.dirname(dir), `Other.scriv.3c4d${WRITING}`),
  ];
  for (const file of [...leftovers, ...others]) {
    await files.writeAll([[file, new Uint8Array([1])]]);
  }
  files.takeChanges();
  const project = await openInMemory(dir, files);
  setItem(project, findItem(indexBinder(project.binder), 'A'), { title: 'Renamed' });
  return { project, files, leftovers };
}

describe('a save of a project that writes cut short left files in', () => {
  it('stops, names each file, says how to remove them, and changes nothing', async () => {
    const { project, files, leftovers } = await leftBehind();
    const stamp = project.modified;
    await expect(saveProject(project)).rejects.toThrow(
      `A write cut short left files beside the project, so the save stopped and changed nothing: ${leftovers[1]}, ${leftovers[0]}. To remove them and save, save again with the remove-leftovers option.`,
    );
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
    expect(project.modified).toBe(stamp);
  });

  it('names the one file it finds as a file, and says how to remove it', () => {
    const error = new LeftoverWritesError(['P.scriv.0f1e.scriv-tools-writing']);
    expect(error.message).toBe(
      'A write cut short left a file beside the project, so the save stopped and changed nothing: P.scriv.0f1e.scriv-tools-writing. To remove it and save, save again with the remove-leftovers option.',
    );
  });

  it('removes them first when it is told to, then saves', async () => {
    const { project, files, leftovers } = await leftBehind();
    const { removed, written } = await saveProject(project, { removeLeftovers: true });
    expect(removed.toSorted()).toEqual(leftovers.toSorted());
    expect(written).toContain(project.file);
    expect(leftovers.filter((file) => files.stamps().has(file))).toEqual([]);
  });

  it('says why it could not look beside the project, and changes nothing', async () => {
    const { project, files } = await leftBehind();
    const refused = Object.assign(new Error('EACCES: permission denied, scandir'), {
      code: 'EACCES',
    });
    const fileSystem = withOwn<FileCalls>(files.promises, {
      readdir: async (): Promise<never> => Promise.reject(refused),
    });
    await expect(saveProject({ ...project, fileSystem })).rejects.toBe(refused);
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });
});
