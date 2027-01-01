import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { describe, expect, it } from 'vite-plus/test';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { withOwn } from '../../test/held-calls.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { textBytes } from './files.ts';
import { openInMemory } from './project.ts';
import { openProject } from './open-project.ts';
import { saveProject } from './save.ts';

/** The made-up folder in memory that the project is in. */
const WORK = path.join(path.sep, 'work');

/** A project opened from a file system in memory, with an item of text for each ID, and that file system. */
async function opened(ids = ['A']) {
  const { dir, files } = fixtureFiles(
    { items: ids.map((id) => ({ id, title: id, text: 'one' })) },
    path.join(WORK, 'Notes.scriv'),
  );
  const calls = memoryFileSystem().promises;
  for (const [file, bytes] of files.all()) {
    await calls.mkdir(path.dirname(file), { recursive: true });
    await calls.writeFile(file, bytes);
  }
  return { project: await openProject(dir, calls), calls };
}

describe('a save of a project read from a file system', () => {
  it('writes back first what a call wrote and removed in its files in memory', async () => {
    const { project, calls } = await opened();
    const added = path.join(project.dir, 'Files', 'Data', 'B', 'content.rtf');
    const gone = path.join(project.dir, 'Files', 'Data', 'A', 'content.rtf');
    await project.files.writeAll([[added, textBytes('{\\rtf1 two}')]]);
    await project.files.writeAll([[gone, undefined]]);
    await saveProject(project);
    expect(new Uint8Array(await calls.readFile(added))).toEqual(textBytes('{\\rtf1 two}'));
    await expect(calls.stat(gone)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(project.files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });

  it('keeps what a call wrote in memory for the next save, when a write stops it part way', async () => {
    const { project, calls } = await opened();
    const [first, second] = ['B', 'C'].map((id) =>
      path.join(project.dir, 'Files', 'Data', id, 'content.rtf'),
    );
    await project.files.writeAll([[first!, textBytes('{\\rtf1 two}')]]);
    await project.files.writeAll([[second!, textBytes('{\\rtf1 three}')]]);
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    const filling = withOwn<FileCalls>(calls, {
      rename: (from: string, to: string) =>
        to === first ? Promise.reject(full) : calls.rename(from, to),
    });
    await expect(saveProject({ ...project, fileSystem: filling })).rejects.toBe(full);
    await saveProject(project);
    expect(new Uint8Array(await calls.readFile(first!))).toEqual(textBytes('{\\rtf1 two}'));
    expect(new Uint8Array(await calls.readFile(second!))).toEqual(textBytes('{\\rtf1 three}'));
  });

  it('keeps what a call removed in memory for the next save, when a removal stops it part way', async () => {
    const { project, calls } = await opened(['A', 'B']);
    const [first, second] = ['A', 'B'].map((id) =>
      path.join(project.dir, 'Files', 'Data', id, 'content.rtf'),
    );
    await project.files.writeAll([[first!, undefined]]);
    await project.files.writeAll([[second!, undefined]]);
    const refused = Object.assign(new Error('EPERM: operation not permitted, rm'), {
      code: 'EPERM',
    });
    const refusing = withOwn<FileCalls>(calls, {
      rm: (at: string, options?: { force?: boolean }) =>
        at === first ? Promise.reject(refused) : calls.rm(at, options),
    });
    await expect(saveProject({ ...project, fileSystem: refusing })).rejects.toBe(refused);
    await saveProject(project);
    await expect(calls.stat(first!)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(calls.stat(second!)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('a save of a project opened in memory', () => {
  it('leaves the record of what changed in its files, for the program that holds them', async () => {
    const { project } = await opened();
    const held = await openInMemory(project.dir, project.files);
    const added = path.join(project.dir, 'held.txt');
    await project.files.writeAll([[added, textBytes('held')]]);
    await saveProject(held);
    expect(project.files.takeChanges().written.get(added)).toEqual(textBytes('held'));
  });
});
