import { describe, expect, it } from 'vite-plus/test';
import { textBytes, readTextAsync } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import { isThere, isFolderThere } from './file-reads.ts';

describe('files in the memory file system', () => {
  it('keep paths from the top apart from the rest, and give each back as it was given', async () => {
    const held = memoryFiles([
      ['/p/a.txt', textBytes('from the top')],
      ['p/a.txt', textBytes('from here')],
    ]);
    expect([
      await readTextAsync(held.promises, '/p/a.txt'),
      await readTextAsync(held.promises, 'p/a.txt'),
    ]).toEqual(['from the top', 'from here']);
    expect([...held.all().keys()].toSorted()).toEqual(['/p/a.txt', 'p/a.txt']);
    expect([await held.promises.readdir('p'), await held.promises.readdir('/p')]).toEqual([
      ['a.txt'],
      ['a.txt'],
    ]);
  });

  it('refuse a read of a folder or of nothing, and a list of a file or of nothing', async () => {
    const held = memoryFiles([['/p/a.txt', textBytes('a')]]);
    await expect(held.promises.readFile('/p')).rejects.toMatchObject({ code: 'EISDIR' });
    await expect(held.promises.readFile('/q.txt')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(held.promises.readdir('/p/a.txt')).rejects.toMatchObject({ code: 'ENOTDIR' });
    await expect(held.promises.readdir('/q')).rejects.toMatchObject({ code: 'ENOENT' });
    expect([
      await isThere(held.promises, '/q'),
      await isFolderThere(held.promises, '/q'),
      await isFolderThere(held.promises, '/p'),
    ]).toEqual([false, false, true]);
  });

  it('hold a folder only while a file is in it', async () => {
    const held = memoryFiles([
      ['/p/a/b/one.txt', textBytes('one')],
      ['/p/two.txt', textBytes('two')],
    ]);
    await held.writeAll([['/p/a/b/one.txt', undefined]]);
    expect([await isThere(held.promises, '/p/a'), await isThere(held.promises, '/p')]).toEqual([
      false,
      true,
    ]);
    await held.writeAll([['/p/two.txt', undefined]]);
    await held.writeAll([['/p', undefined]]);
    expect([await isThere(held.promises, '/p'), held.all().size]).toEqual([false, 0]);
    expect([...held.takeChanges().removed]).toEqual(['/p/a/b/one.txt', '/p/two.txt']);
  });

  it('give a file a new stamp when its bytes change, and keep it for the same bytes', async () => {
    const held = memoryFiles([['/p/a.txt', textBytes('a')]], ['/p/b.mov']);
    const first = new Map(held.stamps());
    await held.writeAll([['/p/a.txt', textBytes('a')]]);
    expect(held.stamps()).toEqual(first);
    await held.writeAll([['/p/a.txt', textBytes('changed')]]);
    held.takeIn('/p/b.mov', textBytes('movie'));
    const changed = new Map(held.stamps());
    expect(changed.get('/p/a.txt')).not.toBe(first.get('/p/a.txt'));
    expect(changed.get('/p/b.mov')).not.toBe(first.get('/p/b.mov'));
    held.takeIn('/p/b.mov', undefined);
    await held.writeAll([['/p/a.txt', undefined]]);
    expect(held.stamps().size).toBe(0);
  });

  it('take each stamp back with its file at a checkpoint', async () => {
    const held = memoryFiles([['/p/a.txt', textBytes('a')]]);
    const before = new Map(held.stamps());
    const goBack = held.checkpoint();
    await held.writeAll([['/p/a.txt', textBytes('changed')]]);
    await held.writeAll([['/p/new.txt', textBytes('new')]]);
    goBack();
    expect(held.stamps()).toEqual(before);
    await held.writeAll([['/p/a.txt', textBytes('again')]]);
    expect(held.stamps().get('/p/a.txt')).toBeGreaterThan(
      Math.max(...before.values(), held.stamps().size),
    );
  });
});
