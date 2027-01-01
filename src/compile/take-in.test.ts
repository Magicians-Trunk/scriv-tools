import * as path from 'node:path';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { textBytes } from '../project/files.ts';
import { openProject } from '../project/open-project.ts';
import { takeInOutside } from './take-in.ts';
import { isThere } from '../project/file-reads.ts';

/** The made-up folder in memory that the project and the files beside it are in. */
const WORK = path.join(path.sep, 'work');

/** A project opened from a file system in memory, which also holds `beside`. */
async function opened(beside: Readonly<Record<string, string>> = {}) {
  const { dir, files } = fixtureFiles({ items: [] }, path.join(WORK, 'Notes.scriv'));
  const calls = memoryFileSystem().promises;
  for (const [file, text] of [
    ...files.all(),
    ...Object.entries(beside).map(([at, words]) => [at, textBytes(words)] as const),
  ]) {
    await calls.mkdir(path.dirname(file), { recursive: true });
    await calls.writeFile(file, text);
  }
  return { project: await openProject(dir, calls), calls };
}

describe('takeInOutside', () => {
  it('takes in a file from outside the project, and lists a folder, whose files it reads when needed', async () => {
    const one = path.join(WORK, 'one.scrformat');
    const inFolder = path.join(WORK, 'art', 'pic.png');
    const { project, calls } = await opened({ [one]: 'one', [inFolder]: 'pic' });
    expect(await isThere(project.files.promises, one)).toBe(false);
    const readFile = vi.spyOn(calls, 'readFile');
    await takeInOutside(project, [one, path.dirname(inFolder), undefined]);
    expect(readFile.mock.calls).toEqual([[one]]);
    expect(await project.files.promises.readFile(one)).toEqual(textBytes('one'));
    expect(await project.files.promises.readFile(inFolder)).toEqual(textBytes('pic'));
  });

  it('holds a path where nothing is as not there, and leaves a path in the project as it is', async () => {
    const { project, calls } = await opened();
    const gone = path.join(WORK, 'gone.png');
    const stat = vi.spyOn(calls, 'stat');
    await takeInOutside(project, [gone, path.join(project.dir, 'Notes.scrivx')]);
    expect(await isThere(project.files.promises, gone)).toBe(false);
    expect(stat.mock.calls).toEqual([[gone]]);
  });

  it('stops on what the file system refuses, as it gave it', async () => {
    const { project, calls } = await opened();
    const refused = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    vi.spyOn(calls, 'stat').mockRejectedValue(refused);
    await expect(takeInOutside(project, [path.join(WORK, 'locked.png')])).rejects.toBe(refused);
  });
});
