import { join } from 'node:path';
import { add, init, remove, setConfig, updateIndex } from 'isomorphic-git';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles, fs, memoryRepo, outsideRepo, write } from '@magicians/test-utils/test-disk';
import { NoRepositoryError } from '../project/project-path.ts';
import { GIT_MODES } from './file-likeness.ts';
import { MOST_BYTES, movedFiles, movedSinceCommit } from './moved-files.ts';
import type { MovedFilesSettings } from './moved-files-settings.ts';

vi.mock(
  'node:fs/promises',
  async () => (await import('@magicians/test-utils/test-disk')).memory.calls,
);

/** Ten lines of text, which git's likeness counts line by line. */
const TEN = Array.from({ length: 10 }, (_, at) => `Line number ${at + 1} of the file\n`).join('');

/** Moves a file in the repository's worktree and index, as `git mv` does. */
async function gitMove(repo: string, from: string, to: string, text: string) {
  await remove({ fs, dir: repo, filepath: from });
  write(repo, to, text);
  await add({ fs, dir: repo, filepath: to });
}

/** Each file under `folder` that moved. */
const moves = async (folder: string, settings?: MovedFilesSettings) =>
  (await movedFiles(folder, settings)).moved;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('movedFiles', () => {
  it('pairs a file that the index no longer holds with a new one that holds its bytes', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'docs/a.md': 'Alpha', 'docs/b.md': 'Beta', 'other/c.md': 'Sea' });
    await gitMove(repo, 'docs/b.md', 'docs/guide/b2.md', 'Beta');
    await gitMove(repo, 'other/c.md', 'docs/c.md', 'Sea');
    expect(await moves(join(repo, 'docs'))).toEqual([
      { from: join(repo, 'docs/b.md'), to: join(repo, 'docs/guide/b2.md') },
    ]);
  });

  it('pairs no files with the same bytes where more than one went or came, and names them', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': 'Alpha', 'b.md': 'Beta', 'c.md': 'Beta', 'd.md': TEN });
    await gitMove(repo, 'a.md', 'in/a.md', 'Alpha');
    write(repo, 'in/a2.md', 'Alpha');
    await add({ fs, dir: repo, filepath: 'in/a2.md' });
    await gitMove(repo, 'b.md', 'in/c.md', 'Beta');
    await remove({ fs, dir: repo, filepath: 'c.md' });
    await gitMove(repo, 'd.md', 'in/d.md', TEN);
    const at = (...files: string[]) => files.map((file) => join(repo, file));
    const found = await movedFiles(repo);
    expect(found.moved).toEqual([{ from: join(repo, 'd.md'), to: join(repo, 'in/d.md') }]);
    expect(found.copies).toEqual([
      { oid: expect.any(String), from: at('a.md'), to: at('in/a.md', 'in/a2.md') },
      { oid: expect.any(String), from: at('b.md', 'c.md'), to: at('in/c.md') },
    ]);
  });

  it('tells a pair of the index whose bytes on the disk differ, or are too many to read', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': 'Alpha', 'b.md': 'Beta', 'c.md': 'Sea' });
    await gitMove(repo, 'a.md', 'in/a.md', 'Alpha');
    await gitMove(repo, 'b.md', 'in/b.md', 'Beta');
    await gitMove(repo, 'c.md', 'in/c.md', 'Sea');
    write(repo, 'in/a.md', 'Other');
    const lstat = disk.lstat.bind(disk);
    vi.spyOn(disk, 'lstat').mockImplementation(async (file) => {
      const stats = await lstat(file);
      return file === join(repo, 'in/b.md')
        ? Object.assign(stats, { size: MOST_BYTES + 1 })
        : stats;
    });
    const found = await movedFiles(repo);
    expect(found.moved.map(({ to }) => to)).toEqual(
      ['in/a.md', 'in/b.md', 'in/c.md'].map((file) => join(repo, file)),
    );
    expect(found.alike.map(({ to }) => to)).toEqual([join(repo, 'in/a.md'), join(repo, 'in/b.md')]);
  });

  it('pairs a file moved and then edited by likeness, as git does, at half alike or more', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, {
      'a.md': TEN,
      'c.md': 'x\r\ny\r\nz\r\n',
      'd.md': TEN,
      'e.md': TEN,
    });
    await gitMove(repo, 'a.md', 'moved/a2.md', TEN.replace('7 of', 'seven of'));
    await gitMove(repo, 'c.md', 'c2.md', 'x\ny\nz\n');
    await gitMove(repo, 'd.md', 'd2.md', TEN.replaceAll(/[1-5] of/g, 'X of'));
    await gitMove(repo, 'e.md', 'e2.md', TEN.replaceAll(/[1-6] of/g, 'X of'));
    expect(await moves(repo)).toEqual([
      { from: join(repo, 'a.md'), to: join(repo, 'moved/a2.md') },
      { from: join(repo, 'c.md'), to: join(repo, 'c2.md') },
      { from: join(repo, 'd.md'), to: join(repo, 'd2.md') },
    ]);
  });

  it('pairs a file with the same bytes before one that is only alike', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'g.md': TEN, 'f.md': TEN.replace('10 of', 'ten of') });
    await remove({ fs, dir: repo, filepath: 'f.md' });
    await gitMove(repo, 'g.md', 'h.md', TEN);
    expect(await moves(repo)).toEqual([{ from: join(repo, 'g.md'), to: join(repo, 'h.md') }]);
  });

  it('reads the whole repository when the folder is its top', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': 'Alpha' });
    await gitMove(repo, 'a.md', 'b.md', 'Alpha');
    expect(await moves(repo)).toEqual([{ from: join(repo, 'a.md'), to: join(repo, 'b.md') }]);
  });

  it('gives each path under the folder as it was given, through a link to the checkout', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'docs/a.md': 'Alpha' });
    await gitMove(repo, 'docs/a.md', 'docs/b.md', 'Alpha');
    const link = `${repo}-link`;
    await fs.promises.symlink(repo, link);
    expect(await moves(join(link, 'docs'))).toEqual([
      { from: join(link, 'docs/a.md'), to: join(link, 'docs/b.md') },
    ]);
  });

  it('leaves out an entry that is no file, such as a submodule', async () => {
    const repo = await memoryRepo();
    const commit = await commitFiles(repo, { 'docs/a.md': 'Alpha' });
    await updateIndex({
      fs,
      dir: repo,
      filepath: 'docs/sub',
      oid: commit,
      mode: GIT_MODES.gitlink,
      add: true,
    });
    await gitMove(repo, 'docs/a.md', 'docs/b.md', 'Alpha');
    expect(await moves(join(repo, 'docs'))).toEqual([
      { from: join(repo, 'docs/a.md'), to: join(repo, 'docs/b.md') },
    ]);
  });

  it("follows the repository's rename settings, status.renames before diff.renames", async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': TEN });
    await gitMove(repo, 'a.md', 'b.md', TEN);
    const moved = [{ from: join(repo, 'a.md'), to: join(repo, 'b.md') }];
    await setConfig({ fs, dir: repo, path: 'diff.renames', value: 'false' });
    expect(await moves(repo)).toEqual([]);
    await setConfig({ fs, dir: repo, path: 'status.renames', value: 'copies' });
    expect(await moves(repo)).toEqual(moved);
    await setConfig({ fs, dir: repo, path: 'status.renames', value: 'false' });
    await setConfig({ fs, dir: repo, path: 'diff.renames', value: 'true' });
    expect(await moves(repo)).toEqual([]);
  });

  it("follows the repository's rename limit, status.renameLimit before diff.renameLimit", async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': TEN, 'b.md': TEN.replace('9 of', 'nine of') });
    await gitMove(repo, 'a.md', 'c.md', TEN.replace('1 of', 'one of'));
    await gitMove(repo, 'b.md', 'd.md', TEN.replace('2 of', 'two of'));
    const both = [
      { from: join(repo, 'a.md'), to: join(repo, 'c.md') },
      { from: join(repo, 'b.md'), to: join(repo, 'd.md') },
    ];
    await setConfig({ fs, dir: repo, path: 'diff.renameLimit', value: '1' });
    expect(await moves(repo)).toEqual([]);
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '0' });
    expect(await moves(repo)).toEqual(both);
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '1' });
    expect(await moves(repo)).toEqual([]);
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '1k' });
    expect(await moves(repo)).toEqual(both);
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '-1' });
    expect(await moves(repo)).toEqual(both);
  });

  it("takes the settings' limit and likeness in place of the repository's limit and git's 50%", async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': TEN, 'b.md': TEN.replace('9 of', 'nine of') });
    await gitMove(repo, 'a.md', 'c.md', TEN.replace('1 of', 'one of'));
    await gitMove(repo, 'b.md', 'd.md', TEN.replace('2 of', 'two of'));
    const both = [
      { from: join(repo, 'a.md'), to: join(repo, 'c.md') },
      { from: join(repo, 'b.md'), to: join(repo, 'd.md') },
    ];
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '1' });
    expect(await moves(repo, { limit: 0 })).toEqual(both);
    await setConfig({ fs, dir: repo, path: 'status.renameLimit', value: '0' });
    expect(await moves(repo, { limit: 1 })).toEqual([]);
    expect(await moves(repo, { likeness: 95 })).toEqual([]);
  });

  it('compares the last commit with the working tree when set, and leaves out what git ignores', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, {
      'docs/a.md': TEN,
      'docs/b.md': 'Beta',
      'docs/c.md': 'Sea',
      'docs/kept.md': 'Kept',
      'other/d.md': 'Dee',
      '.gitignore': 'build\n',
    });
    await fs.promises.unlink(join(repo, 'docs/a.md'));
    await fs.promises.unlink(join(repo, 'docs/b.md'));
    await fs.promises.unlink(join(repo, 'docs/c.md'));
    await fs.promises.unlink(join(repo, 'other/d.md'));
    // A move that git has in its index, with an edit after it that git does not have.
    write(repo, 'docs/guide/a2.md', 'Other words');
    await add({ fs, dir: repo, filepath: 'docs/guide/a2.md' });
    write(repo, 'docs/guide/a2.md', TEN.replace('7 of', 'seven of'));
    write(repo, 'docs/build/b2.md', 'Beta');
    write(repo, 'docs/c2.md', 'Sea');
    write(repo, 'docs/d2.md', 'Dee');
    const docs = join(repo, 'docs');
    expect(await moves(docs, { compareWith: 'working-tree' })).toEqual([
      { from: join(docs, 'a.md'), to: join(docs, 'guide/a2.md') },
      { from: join(docs, 'c.md'), to: join(docs, 'c2.md') },
    ]);
    expect(await moves(repo, { compareWith: 'working-tree' })).toHaveLength(3);
    expect(await moves(docs)).toEqual([]);
    expect(await moves(docs, { compareWith: 'index' })).toEqual([]);
  });

  it('takes no part of a file that a submodule replaces, or that replaces one, as git does', async () => {
    const repo = await memoryRepo();
    const commit = await commitFiles(repo, { 'a.md': TEN });
    const submodule = { fs, dir: repo, filepath: 'a.md', oid: commit, mode: GIT_MODES.gitlink };
    await remove({ fs, dir: repo, filepath: 'a.md' });
    await updateIndex({ ...submodule, add: true });
    write(repo, 'b.md', TEN);
    await add({ fs, dir: repo, filepath: 'b.md' });
    expect(await moves(repo)).toEqual([]);

    // The submodule is in the last commit, and a file takes its place as another file goes.
    await commitFiles(repo, {}, 'The submodule');
    await remove({ fs, dir: repo, filepath: 'a.md' });
    await gitMove(repo, 'b.md', 'a.md', TEN);
    await fs.promises.unlink(join(repo, 'b.md'));
    expect(await moves(repo)).toEqual([]);
    expect(await moves(repo, { compareWith: 'working-tree' })).toEqual([]);
  });

  it('pairs a file that takes the place of a folder', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a/one.md': 'One', 'b.md': TEN });
    await remove({ fs, dir: repo, filepath: 'a/one.md' });
    await fs.promises.unlink(join(repo, 'a/one.md'));
    await fs.promises.rmdir(join(repo, 'a'));
    await gitMove(repo, 'b.md', 'a', TEN);
    expect(await moves(repo)).toEqual([{ from: join(repo, 'b.md'), to: join(repo, 'a') }]);
  });

  it('reads no new file where none went, and names one too large to read where one did', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': TEN, 'kept.md': 'Kept' });
    write(repo, 'video.mov', TEN);
    write(repo, 'b.md', TEN.replace('7 of', 'seven of'));
    const lstat = disk.lstat.bind(disk);
    const read = vi.spyOn(disk, 'readFile');
    vi.spyOn(disk, 'lstat').mockImplementation(async (file) => {
      const stats = await lstat(file);
      return file.endsWith('.mov') ? Object.assign(stats, { size: MOST_BYTES + 1 }) : stats;
    });
    const readFiles = () => read.mock.calls.map(([file]) => file);
    const settings = { compareWith: 'working-tree' } as const;
    expect(await movedFiles(repo, settings)).toEqual({
      moved: [],
      alike: [],
      copies: [],
      tooLarge: [],
    });
    expect(readFiles()).not.toContain(join(repo, 'b.md'));
    await fs.promises.unlink(join(repo, 'a.md'));
    expect(await movedFiles(repo, settings)).toEqual({
      moved: [{ from: join(repo, 'a.md'), to: join(repo, 'b.md') }],
      alike: [{ from: join(repo, 'a.md'), to: join(repo, 'b.md') }],
      copies: [],
      tooLarge: [join(repo, 'video.mov')],
    });
    expect(readFiles()).toContain(join(repo, 'b.md'));
    expect(readFiles()).not.toContain(join(repo, 'video.mov'));
  });

  it('pairs no file with one in a repository inside the working tree', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'docs/a.md': TEN });
    await fs.promises.unlink(join(repo, 'docs/a.md'));
    await init({ fs, dir: join(repo, 'docs/clone'), defaultBranch: 'main' });
    write(repo, 'docs/clone/a.md', TEN);
    expect(await moves(join(repo, 'docs'), { compareWith: 'working-tree' })).toEqual([]);
  });

  it('stops with its own error when the folder is in no git repository', async () => {
    const folder = outsideRepo(await memoryRepo());
    await expect(movedFiles(folder)).rejects.toThrow(NoRepositoryError);
  });
});

describe('movedSinceCommit', () => {
  it('pairs as movedFiles does, and tells the pairs whose bytes differ', async () => {
    const repo = await memoryRepo();
    await commitFiles(repo, { 'a.md': TEN, 'b.md': 'Beta' });
    await gitMove(repo, 'a.md', 'a2.md', TEN.replace('7 of', 'seven of'));
    await gitMove(repo, 'b.md', 'b2.md', 'Beta');
    const alike = { from: join(repo, 'a.md'), to: join(repo, 'a2.md') };
    const same = { from: join(repo, 'b.md'), to: join(repo, 'b2.md') };
    expect(await movedSinceCommit(repo)).toEqual({
      moved: [alike, same],
      alike: [alike],
      copies: [],
      tooLarge: [],
    });
    const sameOnly = await movedSinceCommit(repo, { likeness: 100 });
    expect(sameOnly).toEqual({ moved: [same], alike: [], copies: [], tooLarge: [] });
  });

  it('pairs no file in a folder with no last commit', async () => {
    const none = { moved: [], alike: [], copies: [], tooLarge: [] };
    const repo = await memoryRepo();
    write(repo, 'a.md', TEN);
    expect(await movedSinceCommit(repo, { compareWith: 'working-tree' })).toEqual(none);
    expect(await movedSinceCommit(outsideRepo(repo))).toEqual(none);
  });
});
