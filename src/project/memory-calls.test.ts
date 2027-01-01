import { describe, expect, it } from 'vite-plus/test';
import { textBytes, readTextAsync } from './files.ts';
import { isFailedRead } from './held-files.ts';
import { memoryFiles } from './memory-files.ts';
import { writeFileWholeAsync } from './whole-writes.ts';
import { isThere, isFolderThere } from './file-reads.ts';

/** Files with two read in, one in a folder of its own, and one held by its path alone. */
const held = () =>
  memoryFiles(
    [
      ['/p/a.txt', textBytes('one')],
      ['/p/in/b.txt', textBytes('two')],
    ],
    ['/p/movie.mov'],
  );

/** What changed in files since the last ask: each file written with its text, and those removed. */
function changesIn(files: ReturnType<typeof memoryFiles>) {
  const { written, removed } = files.takeChanges();
  return {
    written: [...written].map(([file, bytes]) => [file, new TextDecoder().decode(bytes)]),
    removed: [...removed],
  };
}

const NOTHING = { written: [], removed: [] };

describe('the promise form of files in memory', () => {
  it('reads what the files hold, as bytes and as text', async () => {
    const files = held();
    expect(await files.promises.readFile('/p/a.txt')).toEqual(textBytes('one'));
    expect(await files.promises.readFile('/p/a.txt', 'utf8')).toBe('one');
    expect(await files.promises.readFile('/p/a.txt', { encoding: 'utf8' })).toBe('one');
    await files.writeAll([['/p/a.txt', textBytes('changed')]]);
    expect(await files.promises.readFile('/p/a.txt', 'utf8')).toBe('changed');
  });

  it('gives a change through any call once', async () => {
    const files = held();
    await files.promises.writeFile('/p/a.txt', 'changed');
    await files.writeAll([['/p/a.txt', textBytes('changed again')]]);
    await files.promises.appendFile('/p/a.txt', ', and more');
    await files.promises.appendFile('/p/log.txt', 'a line');
    await files.promises.rm('/p/in/b.txt');
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('changed again, and more');
    expect(changesIn(files)).toEqual({
      written: [
        ['/p/a.txt', 'changed again, and more'],
        ['/p/log.txt', 'a line'],
      ],
      removed: ['/p/in/b.txt'],
    });
    expect(changesIn(files)).toEqual(NOTHING);
  });

  it('goes back to a checkpoint', async () => {
    const files = held();
    const goBack = files.checkpoint();
    await files.promises.writeFile('/p/a.txt', 'changed');
    await files.promises.writeFile('/p/new.txt', 'new');
    await files.promises.unlink('/p/in/b.txt');
    goBack();
    expect([...files.all()].map(([file]) => file)).toEqual(['/p/a.txt', '/p/in/b.txt']);
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('one');
    expect(changesIn(files)).toEqual(NOTHING);
  });

  it('keeps a file’s bytes apart from those the caller gave', async () => {
    const files = held();
    const bytes = textBytes('mine');
    await files.promises.writeFile('/p/a.txt', bytes);
    bytes.fill(0);
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('mine');
  });

  it('stops a read of a file held by its path alone, in each call that reads', async () => {
    const { promises } = held();
    const movie = '/p/movie.mov';
    expect((await promises.stat(movie)).isFile()).toBe(true);
    const open = await promises.open(movie, 'r');
    for (const reading of [
      () => promises.readFile(movie),
      () => promises.appendFile(movie, 'more'),
      () => promises.copyFile(movie, '/p/copy.mov'),
      () => promises.rename(movie, '/p/moved.mov'),
      () => open.read(new Uint8Array(1), 0, 1, 0),
    ]) {
      const failed = await reading().catch((error: unknown) => error);
      expect(isFailedRead(failed)).toBe(true);
      expect(failed).toMatchObject({
        message: `scriv-tools did not read in the bytes of ${movie}.`,
      });
    }
  });

  it('takes a file written whole, with no trace of its temporary file', async () => {
    const files = held();
    await writeFileWholeAsync(files.promises, '/p/a.txt', 'changed');
    await writeFileWholeAsync(files.promises, '/p/new.txt', 'new');
    expect((await files.promises.readdir('/p')).toSorted()).toEqual([
      'a.txt',
      'in',
      'movie.mov',
      'new.txt',
    ]);
    expect(changesIn(files)).toEqual({
      written: [
        ['/p/a.txt', 'changed'],
        ['/p/new.txt', 'new'],
      ],
      removed: [],
    });
  });

  it('gives the removal of a file it made, once its making was taken', async () => {
    const files = held();
    await files.promises.writeFile('/p/new.txt', 'new');
    files.takeChanges();
    await files.promises.unlink('/p/new.txt');
    expect(changesIn(files)).toEqual({ written: [], removed: ['/p/new.txt'] });
    await files.promises.writeFile('/p/new.txt', 'back');
    await files.writeAll([['/p/a.txt', undefined]]);
    await files.promises.writeFile('/p/a.txt', 'back');
    await files.promises.rm('/p/a.txt');
    expect(changesIn(files)).toEqual({ written: [['/p/new.txt', 'back']], removed: ['/p/a.txt'] });
  });
});

describe('a path renamed in memory', () => {
  it('takes the place of a file, and moves a folder with all it holds', async () => {
    const files = held();
    await files.promises.rename('/p/a.txt', '/p/in/b.txt');
    await files.promises.rename('/p/in', '/p/out');
    expect([...files.all().keys()]).toEqual(['/p/out/b.txt']);
    expect(await readTextAsync(files.promises, '/p/out/b.txt')).toBe('one');
    expect(await isThere(files.promises, '/p/in')).toBe(false);
    expect(changesIn(files)).toEqual({
      written: [['/p/out/b.txt', 'one']],
      removed: ['/p/a.txt', '/p/in/b.txt'],
    });
  });

  it('stays as it is under its own name', async () => {
    const files = held();
    await files.promises.rename('/p/a.txt', '/p/a.txt');
    expect(await readTextAsync(files.promises, '/p/a.txt')).toBe('one');
    expect(changesIn(files)).toEqual(NOTHING);
  });

  it('takes the place of an empty folder alone', async () => {
    const files = held();
    await files.promises.mkdir('/p/empty');
    await files.promises.rename('/p/in', '/p/empty');
    expect(await readTextAsync(files.promises, '/p/empty/b.txt')).toBe('two');
    await files.promises.mkdir('/p/other');
    await files.promises.rename('/p/other', '/p/moved');
    expect([
      await isThere(files.promises, '/p/other'),
      await isFolderThere(files.promises, '/p/moved'),
    ]).toEqual([false, true]);
  });

  it('changes nothing where one of its files is held by its path alone', async () => {
    const files = memoryFiles([['/p/in/a.txt', textBytes('a')]], ['/p/in/movie.mov']);
    await files.promises.mkdir('/p/empty');
    await expect(files.promises.rename('/p/in', '/p/empty')).rejects.toThrow(
      'scriv-tools did not read in the bytes of /p/in/movie.mov.',
    );
    expect(await isFolderThere(files.promises, '/p/empty')).toBe(true);
    expect(changesIn(files)).toEqual(NOTHING);
  });

  it('is refused as node refuses it, and nothing changes', async () => {
    const files = held();
    await files.writeAll([['/p/full/c.txt', textBytes('three')]]);
    files.takeChanges();
    const refusals = [
      ['/p/none', '/p/x', 'ENOENT'],
      ['/p/a.txt', '/none/a.txt', 'ENOENT'],
      ['/p/a.txt', '/p/in', 'EISDIR'],
      ['/p/in', '/p/a.txt', 'ENOTDIR'],
      ['/p/in', '/p/full', 'ENOTEMPTY'],
    ] as const;
    for (const [from, to, code] of refusals) {
      await expect(files.promises.rename(from, to)).rejects.toMatchObject({ code });
    }
    expect(changesIn(files)).toEqual(NOTHING);
  });
});

describe('a file copied in memory', () => {
  it('goes over one there, unless the mode refuses it', async () => {
    const files = held();
    const { promises } = files;
    await promises.copyFile('/p/a.txt', '/p/copy.txt', promises.constants.COPYFILE_EXCL);
    await expect(
      promises.copyFile('/p/a.txt', '/p/in/b.txt', promises.constants.COPYFILE_EXCL),
    ).rejects.toMatchObject({ code: 'EEXIST' });
    await promises.copyFile('/p/a.txt', '/p/in/b.txt');
    expect(changesIn(files).written).toEqual([
      ['/p/copy.txt', 'one'],
      ['/p/in/b.txt', 'one'],
    ]);
  });
});

describe('a path removed in memory', () => {
  it('goes with all it holds where the call asks for that', async () => {
    const files = held();
    await files.promises.mkdir('/p/empty/inner', { recursive: true });
    await files.promises.rm('/p/empty', { recursive: true });
    await files.promises.rm('/p/in', { recursive: true });
    await files.promises.rm('/p/none', { force: true });
    expect((await files.promises.readdir('/p')).toSorted()).toEqual(['a.txt', 'movie.mov']);
    expect(changesIn(files)).toEqual({ written: [], removed: ['/p/in/b.txt'] });
  });

  it('is refused where it is not there, or is a folder', async () => {
    const { promises } = held();
    await expect(promises.rm('/p/none')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(promises.rm('/p/none', { recursive: true })).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(promises.rm('/p/in')).rejects.toMatchObject({ code: 'ERR_FS_EISDIR' });
    await expect(promises.unlink('/p/none')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(promises.rmdir('/p/in')).rejects.toMatchObject({ code: 'ENOTEMPTY' });
  });
});

describe('a file opened in memory', () => {
  it('is written anew, and read from a place in it', async () => {
    const files = held();
    const writing = await files.promises.open('/p/a.txt', 'w');
    await writing.writeFile('abc');
    await writing.writeFile(textBytes('def'));
    await writing.sync();
    await writing.close();
    expect(changesIn(files).written).toEqual([['/p/a.txt', 'abcdef']]);
    const reading = await files.promises.open('/p/a.txt', 'r');
    const buffer = new Uint8Array(4);
    expect(await reading.read(buffer, 1, 3, 4)).toEqual({ bytesRead: 2 });
    expect([...buffer]).toEqual([0, ...textBytes('ef'), 0]);
    expect(await reading.read(buffer, 0, 4, 6)).toEqual({ bytesRead: 0 });
    await expect(files.promises.open('/p/none', 'r')).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('what the files in memory say of a path', () => {
  it('lists a folder by name, and with the kind and folder of each entry', async () => {
    const { promises } = held();
    expect((await promises.readdir('/p')).toSorted()).toEqual(['a.txt', 'in', 'movie.mov']);
    const entries = await promises.readdir('/p', { withFileTypes: true, recursive: true });
    const kinds = entries.map((entry): [string, boolean, boolean] => [
      `${entry.parentPath}/${entry.name}`,
      entry.isFile(),
      entry.isDirectory(),
    ]);
    expect(kinds.toSorted(([one], [other]) => one.localeCompare(other))).toEqual([
      ['/p/a.txt', true, false],
      ['/p/in', false, true],
      ['/p/in/b.txt', true, false],
      ['/p/movie.mov', true, false],
    ]);
  });

  it('names each path as the caller does, from the top or from here', async () => {
    const files = memoryFiles([['here/a.txt', textBytes('a')]]);
    const { promises } = files;
    expect(await promises.mkdir('/top/inner', { recursive: true })).toBe('/top');
    expect(await promises.mkdir('/top/inner', { recursive: true })).toBeUndefined();
    expect(await promises.realpath('/top/inner')).toBe('/top/inner');
    expect(await promises.realpath('here/a.txt')).toBe('here/a.txt');
    expect(await promises.realpath('/')).toBe('/');
    await promises.access('here/a.txt');
    await expect(promises.access('here/none')).rejects.toThrow("'here/none'");
    const failed = await promises.readFile('/top/none').catch((error: unknown) => error);
    expect(failed).toMatchObject({ code: 'ENOENT', path: '/top/none' });
    expect(String(failed)).toContain("'/top/none'");
  });

  it('refuses a write where no folder is, or over a folder', async () => {
    const files = held();
    await expect(files.promises.writeFile('/none/a.txt', 'a')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(files.promises.writeFile('/p/in', 'a')).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(files.promises.readFile('/p/in')).rejects.toMatchObject({ code: 'EISDIR' });
    expect(changesIn(files)).toEqual(NOTHING);
  });

  it('keeps who may run a file, and holds no links', async () => {
    const { promises } = held();
    await promises.writeFile('/p/run.sh', 'run', { mode: 0o755 });
    await promises.writeFile('/p/a.txt', 'text', 'utf8');
    expect((await promises.lstat('/p/run.sh')).mode & 0o777).toBe(0o755);
    await promises.chmod('/p/run.sh', 0o600);
    expect((await promises.stat('/p/run.sh')).mode & 0o777).toBe(0o600);
    await expect(promises.symlink('/p/a.txt', '/p/link')).rejects.toMatchObject({ code: 'EPERM' });
    await expect(promises.readlink('/p/a.txt')).rejects.toMatchObject({ code: 'EINVAL' });
    await expect(promises.readlink('/p/a.txt', { encoding: 'buffer' })).rejects.toMatchObject({
      code: 'EINVAL',
    });
  });
});
