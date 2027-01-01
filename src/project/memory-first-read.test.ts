import { describe, expect, it } from 'vite-plus/test';
import type { FoundAs } from './unread-files.ts';
import { textBytes, readTextAsync } from './files.ts';
import { isFailedRead } from './held-files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { isThere } from './file-reads.ts';

const MOVIE = '/p/in/movie.mov';
const FOUND: FoundAs = { size: 5, mtimeMs: 1000 };

/**
 * Files with one read in and a movie held by its path alone, whose read waits until the test ends
 * it. `asked` has each read that the origin was asked for.
 */
function waiting() {
  const asked: { file: string; found: FoundAs | undefined }[] = [];
  const reads: PromiseWithResolvers<Uint8Array>[] = [];
  const files = memoryFiles([['/p/a.txt', textBytes('one')]], [[MOVIE, FOUND]], {
    read(file, found) {
      asked.push({ file, found });
      const read = Promise.withResolvers<Uint8Array>();
      reads.push(read);
      return read.promise;
    },
  });
  return {
    files,
    asked,
    letGo: () => reads.at(-1)!.resolve(textBytes('movie')),
    fail: (failed: Error) => reads.at(-1)!.reject(failed),
  };
}

const NO_CHANGES = { written: new Map(), removed: new Set() };

/** What files hold of each file but its bytes: its stamp, in order. */
const stampsOf = (files: MemoryFiles) => [...files.stamps()];

describe('the first read of a file held by its path alone', () => {
  it('waits for where the file came from, and changes nothing', async () => {
    const { files, asked, letGo } = waiting();
    const before = stampsOf(files);
    const read = files.promises.readFile(MOVIE, 'utf8');
    letGo();
    expect(await read).toBe('movie');
    expect(asked).toEqual([{ file: MOVIE, found: FOUND }]);
    expect(stampsOf(files)).toEqual(before);
    expect(files.unread().size).toBe(0);
    expect(files.takeChanges()).toEqual(NO_CHANGES);
    expect(await readTextAsync(files.promises, MOVIE)).toBe('movie');
    expect(await files.promises.readFile(MOVIE, 'utf8')).toBe('movie');
    expect(asked).toHaveLength(1);
  });

  it('is one for two calls that need the file at the same time', async () => {
    const { files, asked, letGo } = waiting();
    const reads = [files.promises.readFile(MOVIE, 'utf8'), files.promises.readFile(MOVIE, 'utf8')];
    letGo();
    expect(await Promise.all(reads)).toEqual(['movie', 'movie']);
    expect(asked).toHaveLength(1);
  });

  it('stops each call that waits when it fails, and the next call tries again', async () => {
    const { files, asked, letGo, fail } = waiting();
    const before = stampsOf(files);
    const refused = new Error('EACCES: permission denied, open movie.mov');
    const reads = Promise.allSettled([
      files.promises.readFile(MOVIE),
      files.promises.readFile(MOVIE),
    ]);
    fail(refused);
    expect(await reads).toEqual([
      { status: 'rejected', reason: refused },
      { status: 'rejected', reason: refused },
    ]);
    expect([...files.unread()]).toEqual([MOVIE]);
    expect(stampsOf(files)).toEqual(before);
    expect(files.takeChanges()).toEqual(NO_CHANGES);
    const again = files.promises.readFile(MOVIE, 'utf8');
    letGo();
    expect(await again).toBe('movie');
    expect(asked).toHaveLength(2);
  });

  it('marks what stopped it as a failed read, with or without an origin', async () => {
    const { files, fail } = waiting();
    const refused = new Error('EACCES: permission denied, open movie.mov');
    expect(isFailedRead(refused)).toBe(false);
    const read = files.promises.readFile(MOVIE);
    fail(refused);
    await expect(read).rejects.toBe(refused);
    expect(isFailedRead(refused)).toBe(true);
    const alone = memoryFiles([], [MOVIE]);
    const stopped: unknown = await alone.promises.readFile(MOVIE).catch((failed) => failed);
    expect(isFailedRead(stopped)).toBe(true);
  });

  it('stays when the files go back to a checkpoint, with the file as it was', async () => {
    const { files, letGo } = waiting();
    const before = stampsOf(files);
    const goBack = files.checkpoint();
    const read = files.promises.readFile(MOVIE);
    letGo();
    await read;
    await files.writeAll([[MOVIE, textBytes('edited')]]);
    goBack();
    expect(await readTextAsync(files.promises, MOVIE)).toBe('movie');
    expect(new Map(stampsOf(files))).toEqual(new Map(before));
    expect(files.takeChanges()).toEqual(NO_CHANGES);
  });

  it('ends in the file as it was found, and not over an edit or a change on the disk', async () => {
    const { files, letGo } = waiting();
    const goBack = files.checkpoint();
    const read = files.promises.readFile(MOVIE, 'utf8');
    files.takeIn(MOVIE, textBytes('from the disk'));
    letGo();
    expect(await read).toBe('movie');
    expect(await readTextAsync(files.promises, MOVIE)).toBe('from the disk');
    goBack();
    expect(await readTextAsync(files.promises, MOVIE)).toBe('movie');
  });
});

describe('a call that changes a file held by its path alone', () => {
  it('reads it first, then adds to it, copies it and moves it', async () => {
    const { files, letGo } = waiting();
    const copying = files.promises.copyFile(MOVIE, '/p/copy.mov');
    letGo();
    await copying;
    await files.promises.appendFile(MOVIE, ', and more');
    await files.promises.rename('/p/in', '/p/out');
    expect(await readTextAsync(files.promises, '/p/copy.mov')).toBe('movie');
    expect(await readTextAsync(files.promises, '/p/out/movie.mov')).toBe('movie, and more');
    expect([...files.takeChanges().removed]).toEqual([MOVIE]);
  });

  it('keeps an edit that comes while it waits', async () => {
    const adding = waiting();
    const added = adding.files.promises.appendFile(MOVIE, ', and more');
    await adding.files.writeAll([[MOVIE, textBytes('edited')]]);
    adding.letGo();
    await added;
    expect(await readTextAsync(adding.files.promises, MOVIE)).toBe('edited, and more');
    const moving = waiting();
    const moved = moving.files.promises.rename('/p/in', '/p/out');
    await moving.files.writeAll([[MOVIE, textBytes('edited')]]);
    await moving.files.writeAll([['/p/in/new.txt', textBytes('new')]]);
    moving.letGo();
    await moved;
    expect(await readTextAsync(moving.files.promises, '/p/out/movie.mov')).toBe('edited');
    expect(await readTextAsync(moving.files.promises, '/p/out/new.txt')).toBe('new');
    expect(await isThere(moving.files.promises, '/p/in')).toBe(false);
  });
});

describe('a copy of files in memory', () => {
  it('has what either reads, through one read', async () => {
    const { files, asked, letGo } = waiting();
    const copy = files.copy();
    expect(stampsOf(copy)).toEqual(stampsOf(files));
    const reads = [copy.promises.readFile(MOVIE, 'utf8'), files.promises.readFile(MOVIE, 'utf8')];
    letGo();
    expect(await Promise.all(reads)).toEqual(['movie', 'movie']);
    expect(asked).toHaveLength(1);
    expect([files.unread().size, copy.unread().size]).toEqual([0, 0]);
    expect((await copy.promises.readFile(MOVIE)).buffer).toBe(
      (await files.promises.readFile(MOVIE)).buffer,
    );
  });

  it('keeps its changes to itself, under stamps that no other copy gives', async () => {
    const { files } = waiting();
    await files.writeAll([['/p/earlier.txt', textBytes('earlier')]]);
    const copy = files.copy();
    expect(copy.takeChanges()).toEqual(NO_CHANGES);
    await copy.writeAll([['/p/a.txt', textBytes('in the copy')]]);
    await files.writeAll([['/p/a.txt', textBytes('here')]]);
    await copy.writeAll([[MOVIE, undefined]]);
    expect([
      await readTextAsync(copy.promises, '/p/a.txt'),
      await readTextAsync(files.promises, '/p/a.txt'),
    ]).toEqual(['in the copy', 'here']);
    expect(copy.stamps().get('/p/a.txt')).not.toBe(files.stamps().get('/p/a.txt'));
    expect(await isThere(files.promises, MOVIE)).toBe(true);
    expect([...files.takeChanges().written.keys()]).toEqual(['/p/earlier.txt', '/p/a.txt']);
  });
});

describe('what files in memory keep of a file', () => {
  it('is its size, and its time as found until it changes', async () => {
    const { files } = waiting();
    const { promises } = files;
    expect(await promises.stat('/p/a.txt')).toMatchObject({ size: 3 });
    expect(await promises.stat(MOVIE)).toMatchObject(FOUND);
    expect(await promises.lstat(MOVIE)).toMatchObject(FOUND);
    await files.writeAll([[MOVIE, textBytes('edited')]]);
    const edited = await promises.stat(MOVIE);
    expect([edited.size, edited.mtimeMs === FOUND.mtimeMs]).toEqual([6, false]);
    expect((await memoryFiles([], ['/p/new.pdf']).promises.stat('/p/new.pdf')).size).toBe(0);
    expect((await promises.stat('/p')).isDirectory()).toBe(true);
  });

  it('is the bytes once, in the array that it was given', async () => {
    const bytes = textBytes('once');
    const files = memoryFiles([['/p/a.txt', bytes]]);
    expect((await files.promises.readFile('/p/a.txt')).buffer).toBe(bytes.buffer);
    await files.writeAll([['/p/a.txt', textBytes('once')]]);
    expect(files.takeChanges().written.get('/p/a.txt')!.buffer).toBe(bytes.buffer);
  });

  it('is under one name, however the path is written', async () => {
    const files = memoryFiles([['/p/in//a.txt', textBytes('a')]]);
    await files.writeAll([['/p/./in/a.txt', textBytes('changed')]]);
    expect(await readTextAsync(files.promises, '/p/in/a.txt')).toBe('changed');
    await files.promises.rename('/p//in/', '/p/out/');
    expect([...files.all().keys()]).toEqual(['/p/out/a.txt']);
    await files.promises.rename('/p/out/a.txt', '/p//out/a.txt');
    await files.promises.rename('/p/out', '/p/out/');
    expect(await readTextAsync(files.promises, '/p/out/a.txt')).toBe('changed');
    files.takeIn('/p//out/a.txt', undefined);
    expect(await isThere(files.promises, '/p/out')).toBe(false);
    const unread = memoryFiles([], ['/p/movie.mov']);
    const refusal = {
      message: 'scriv-tools did not read in the bytes of /p/movie.mov.',
    };
    await expect(unread.promises.readFile('/p//movie.mov')).rejects.toMatchObject(refusal);
  });
});
