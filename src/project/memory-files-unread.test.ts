import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { projectDocuments } from '../document/document.ts';
import { insertParagraphs } from '../edit/edit.ts';
import { textBytes, readTextAsync } from './files.ts';
import { isFailedRead } from './held-files.ts';
import { memoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import { saveProject } from './save.ts';
import { isThere, isFolderThere } from './file-reads.ts';

const unreadOne = () =>
  memoryFiles([['/p/a/one.txt', textBytes('one')]], ['/p/a/movie.mov', '/p/b/two.pdf']);

/** What a read of a file throws, if anything. */
async function readFailure(files: ReturnType<typeof memoryFiles>, file: string) {
  try {
    await files.promises.readFile(file);
  } catch (failed) {
    return failed;
  }
  return undefined;
}

describe('files held by their paths alone', () => {
  it('are there, and list, but reading one says it is not read in yet', async () => {
    const held = unreadOne();
    expect([
      await isThere(held.promises, '/p/a/movie.mov'),
      await isThere(held.promises, '/p/b'),
    ]).toEqual([true, true]);
    expect([
      await isFolderThere(held.promises, '/p/b'),
      await isFolderThere(held.promises, '/p/b/two.pdf'),
    ]).toEqual([true, false]);
    expect((await held.promises.readdir('/p/a')).toSorted()).toEqual(['movie.mov', 'one.txt']);
    const failed = await readFailure(held, '/p/b/two.pdf');
    expect(isFailedRead(failed)).toBe(true);
    expect(failed).toMatchObject({
      message: 'scriv-tools did not read in the bytes of /p/b/two.pdf.',
    });
    expect([...held.unread()]).toEqual(['/p/a/movie.mov', '/p/b/two.pdf']);
    expect([...held.all().keys()]).toEqual(['/p/a/one.txt']);
  });

  it('read once taken in, which is no change to write back', async () => {
    const held = unreadOne();
    held.takeIn('/p/b/two.pdf', textBytes('pdf'));
    held.takeIn('/p/a/movie.mov', undefined);
    expect(await readTextAsync(held.promises, '/p/b/two.pdf')).toBe('pdf');
    expect([await isThere(held.promises, '/p/a/movie.mov'), held.unread().size]).toEqual([
      false,
      0,
    ]);
    const { written, removed } = held.takeChanges();
    expect([written.size, removed.size]).toEqual([0, 0]);
  });

  it('come in by their paths later too, as no change to write back, and read from the origin', async () => {
    const asked: string[] = [];
    const held = memoryFiles([['/p/one.txt', textBytes('one')]], [], {
      async read(file, found) {
        asked.push(`${file} ${found?.size}`);
        return textBytes('two');
      },
    });
    held.takeInUnread('/q/two.txt', { size: 3, mtimeMs: 1 });
    expect(await isThere(held.promises, '/q/two.txt')).toBe(true);
    expect([held.isUnread('/q/two.txt'), held.isUnread('/p/one.txt')]).toEqual([true, false]);
    expect(held.isUnread('/q/none.txt')).toBe(false);
    expect(asked).toEqual([]);
    expect(await readTextAsync(held.promises, '/q/two.txt')).toBe('two');
    expect(held.isUnread('/q/two.txt')).toBe(false);
    expect(asked).toEqual(['/q/two.txt 3']);
    const { written, removed } = held.takeChanges();
    expect([written.size, removed.size]).toEqual([0, 0]);
  });

  it('are written over and removed as any file is', async () => {
    const held = unreadOne();
    await held.writeAll([['/p/b/two.pdf', textBytes('new')]]);
    await held.writeAll([['/p/a/movie.mov', undefined]]);
    expect(await readTextAsync(held.promises, '/p/b/two.pdf')).toBe('new');
    expect(await isThere(held.promises, '/p/a/movie.mov')).toBe(false);
    const { written, removed } = held.takeChanges();
    expect([...written.keys()]).toEqual(['/p/b/two.pdf']);
    expect([...removed]).toEqual(['/p/a/movie.mov']);
    expect(held.unread().size).toBe(0);
  });

  it('are held with their bytes when the bytes are given too', async () => {
    const held = memoryFiles([['/p/one.txt', textBytes('one')]], ['/p/one.txt']);
    expect([await readTextAsync(held.promises, '/p/one.txt'), held.unread().size]).toEqual([
      'one',
      0,
    ]);
  });
});

describe('a project with research not read in', () => {
  it('saves a document without reading, writing or removing what was not read in', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const research = [
      path.join(dir, 'Files', 'Data', 'B', 'content.pdf'),
      path.join(dir, 'Snapshots', 'A.snapshots', '2024-01-01-00-00-00-0000.rtf'),
    ];
    const held = memoryFiles(files.all(), research);
    const project = await openInMemory(dir, held);
    const document = await projectDocuments(dir, held).promises.text('A');
    await insertParagraphs(project, document, 1, [{ text: 'two' }]);
    await saveProject(project, { documents: new Map([['A', { content: document }]]) });
    const { written, removed } = held.takeChanges();
    expect(written.size).toBeGreaterThan(0);
    expect(research.filter((file) => written.has(file) || removed.has(file))).toEqual([]);
    expect([...held.unread()]).toEqual(research);
  });
});

/** The files as held, read in or not, without their changes. */
const state = (held: ReturnType<typeof memoryFiles>) => ({
  bytes: [...held.all()].map(([file, bytes]) => [file, new TextDecoder().decode(bytes)]),
  unread: [...held.unread()].toSorted(),
});

describe('going back to a checkpoint', () => {
  it('takes every file back as it was, read in or not, with its changes to write back', async () => {
    const held = unreadOne();
    await held.writeAll([['/p/a/earlier.txt', textBytes('earlier')]]);
    await held.writeAll([['/p/a/gone.txt', undefined]]);
    await held.writeAll([['/p/a/gone.txt', textBytes('gone')]]);
    await held.writeAll([['/p/a/gone.txt', undefined]]);
    const before = state(held);
    const goBack = held.checkpoint();
    await held.writeAll([['/p/a/one.txt', textBytes('changed')]]);
    await held.writeAll([['/p/a/one.txt', textBytes('changed again')]]);
    await held.writeAll([['/p/a/new.txt', textBytes('new')]]);
    await held.writeAll([['/p/a/movie.mov', undefined]]);
    await held.writeAll([['/p/a/earlier.txt', undefined]]);
    held.takeIn('/p/b/two.pdf', textBytes('pdf'));
    await held.writeAll([['/p/a/gone.txt', textBytes('back')]]);
    goBack();
    expect(state(held)).toEqual(before);
    const { written, removed } = held.takeChanges();
    expect([[...written.keys()], [...removed]]).toEqual([['/p/a/earlier.txt'], ['/p/a/gone.txt']]);
  });

  it('puts a file back where a folder took its place, and a folder where a file did', async () => {
    const held = memoryFiles([
      ['/p/a', textBytes('a file')],
      ['/p/b/in.txt', textBytes('in a folder')],
    ]);
    const before = state(held);
    const goBack = held.checkpoint();
    await held.writeAll([['/p/a', undefined]]);
    await held.writeAll([['/p/a/in.txt', textBytes('new')]]);
    await held.writeAll([['/p/b/in.txt', undefined]]);
    await held.writeAll([['/p/b', textBytes('new')]]);
    goBack();
    expect(state(held)).toEqual(before);
  });

  it('does nothing once it has gone back, or once the changes are taken or another starts', async () => {
    const held = unreadOne();
    const goBack = held.checkpoint();
    await held.writeAll([['/p/a/new.txt', textBytes('new')]]);
    goBack();
    await held.writeAll([['/p/a/after.txt', textBytes('after')]]);
    goBack();
    expect(await isThere(held.promises, '/p/a/after.txt')).toBe(true);
    const taken = held.checkpoint();
    held.takeChanges();
    await held.writeAll([['/p/a/kept.txt', textBytes('kept')]]);
    taken();
    const older = held.checkpoint();
    held.checkpoint();
    await held.writeAll([['/p/a/also.txt', textBytes('also')]]);
    older();
    expect([
      await isThere(held.promises, '/p/a/kept.txt'),
      await isThere(held.promises, '/p/a/also.txt'),
    ]).toEqual([true, true]);
  });
});
