import type { FileCalls, OpenFile } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { withOwn } from '../../test/held-calls.ts';
import { onPlatform } from '../../test/on-platform.ts';
import { FolderSyncError } from './folder-sync-error.ts';
import { isNameBeside } from './beside-project.ts';
import { writtenOrRefused } from './refused-writes.ts';
import type { RefusedWrite } from './refused-writes.ts';
import { WRITING } from './sitting-files.ts';
import {
  projectAround,
  syncFolderAsync,
  temporaryBeside,
  temporaryFor,
  writeFileWholeAsync,
} from './whole-writes.ts';

/** The folder of the test's file system, which holds one file, `a.rtf`. */
const DIR = '/p';

/** The file in the folder, as it was before a write. */
const FILE = path.join(DIR, 'a.rtf');

/** A file system in memory that holds the folder, with its own calls, and the steps it took. */
function held() {
  const calls = memoryFileSystem({ [FILE]: 'old' }).promises;
  return { calls, text: (file: string) => calls.readFile(file, 'utf8') };
}

/** The calls of `calls`, with each file or folder opened held as `hold` changes it. */
function holding(calls: FileCalls, hold: (file: OpenFile, at: string) => OpenFile): FileCalls {
  return withOwn<FileCalls>(calls, {
    open: async (at: string, flags: 'r' | 'w') => hold(await calls.open(at, flags), at),
  });
}

/** What a disk says when it fails to sync. */
const eio = Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' });

/** What Windows says when a folder is opened to sync it. */
const notOnWindows = Object.assign(new Error('EISDIR: illegal operation on a directory, open'), {
  code: 'EISDIR',
});

/** How many bytes the name of a file takes. */
const bytesIn = (file: string) => new TextEncoder().encode(path.basename(file)).length;

describe('the temporary file of a write', () => {
  it("goes beside a project's .scriv, named with the project and an ID of the write's own", () => {
    const file = '/docs/P.scriv/Files/Data/A/content.rtf';
    const temporary = temporaryFor(file);
    expect(path.dirname(temporary)).toBe('/docs');
    expect(isNameBeside('/docs/P.scriv', path.basename(temporary), WRITING)).toBe(true);
    expect(temporary).not.toContain('content.rtf');
    expect(temporaryFor(file)).not.toBe(temporary);
  });

  it('goes beside a file in no project, and is new for each write', () => {
    const one = temporaryFor('/docs/notes.md');
    expect(path.dirname(one)).toBe('/docs');
    expect(path.basename(one).startsWith('notes.md.')).toBe(true);
    expect(one.endsWith(WRITING)).toBe(true);
    expect(temporaryFor('/docs/notes.md')).not.toBe(one);
  });

  it('has a name that the disk holds, however long the name of the file is', () => {
    for (const name of [
      `${'a'.repeat(252)}.md`,
      `${'é'.repeat(126)}.md`,
      `${'🎩'.repeat(63)}.md`,
    ]) {
      const file = path.join('/docs', name);
      for (const temporary of [temporaryFor(file), temporaryBeside(file, WRITING)]) {
        expect(bytesIn(temporary)).toBeLessThanOrEqual(255);
        expect(bytesIn(temporary)).toBeGreaterThan(251);
        expect(path.dirname(temporary)).toBe('/docs');
        expect(temporary.endsWith(WRITING)).toBe(true);
        expect(temporary.isWellFormed()).toBe(true);
      }
    }
    expect(temporaryBeside('/docs/a.md', '.end')).toBe('/docs/a.md.end');
  });

  it('finds the .scriv that holds a file, at any depth, and none outside a project', () => {
    expect(projectAround('/docs/P.scriv/P.scrivx')).toBe('/docs/P.scriv');
    expect(projectAround('/docs/P.scriv/Files/Data/A/content.rtf')).toBe('/docs/P.scriv');
    expect(projectAround('/docs/notes.md')).toBeUndefined();
    expect(projectAround('notes.md')).toBeUndefined();
  });
});

describe('writing a file whole', () => {
  it("puts a project's file in place from beside the .scriv, and leaves nothing beside it", async () => {
    const project = path.join(DIR, 'P.scriv');
    const file = path.join(project, 'Files', 'styles.xml');
    const calls = memoryFileSystem({ [file]: 'old' }).promises;
    const steps: string[] = [];
    const watched = withOwn<FileCalls>(calls, {
      rename: async (from: string, to: string) => {
        steps.push(from);
        await calls.rename(from, to);
      },
    });
    await writeFileWholeAsync(watched, file, 'new');
    expect(path.dirname(steps[0]!)).toBe(DIR);
    expect(await calls.readFile(file, 'utf8')).toBe('new');
    expect(await calls.readdir(DIR)).toEqual(['P.scriv']);
    expect(await calls.readdir(path.join(project, 'Files'))).toEqual(['styles.xml']);
  });

  it('puts the new bytes in its place, and leaves nothing else beside it', async () => {
    const { calls, text } = held();
    await writeFileWholeAsync(calls, FILE, new TextEncoder().encode('new'));
    await writeFileWholeAsync(calls, path.join(DIR, 'b.md'), 'text', path.join(DIR, 'b.md.saving'));
    expect(await text(FILE)).toBe('new');
    expect(await text(path.join(DIR, 'b.md'))).toBe('text');
    expect((await calls.readdir(DIR)).toSorted()).toEqual(['a.rtf', 'b.md']);
  });

  it('puts each of two writes to one file at once in its place whole', async () => {
    const { calls, text } = held();
    await Promise.all([
      writeFileWholeAsync(calls, FILE, 'the first write, the longer'),
      writeFileWholeAsync(calls, FILE, 'the second'),
    ]);
    expect(['the first write, the longer', 'the second']).toContain(await text(FILE));
    expect(await calls.readdir(DIR)).toEqual(['a.rtf']);
  });

  it('leaves the old bytes, and no temporary file, when the disk fills partway through', async () => {
    const { calls, text } = held();
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    const filling = holding(calls, (file) =>
      withOwn<OpenFile>(file, {
        writeFile: async () => {
          await file.writeFile('ne');
          throw full;
        },
      }),
    );
    await expect(writeFileWholeAsync(filling, FILE, 'new')).rejects.toThrow(full);
    expect(await text(FILE)).toBe('old');
    expect(await calls.readdir(DIR)).toEqual(['a.rtf']);
  });

  it('leaves the old bytes, and no temporary file, when it cannot take the old one’s place', async () => {
    const { calls, text } = held();
    const refused = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    const refusing = withOwn<FileCalls>(calls, {
      rename: () => Promise.reject(refused),
    });
    await expect(writeFileWholeAsync(refusing, FILE, 'new')).rejects.toThrow(refused);
    expect(await text(FILE)).toBe('old');
    expect(await calls.readdir(DIR)).toEqual(['a.rtf']);
  });

  it('says what stopped the write even when the temporary file will not go', async () => {
    const { calls, text } = held();
    const refused = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    const busy = Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    const refusing = withOwn<FileCalls>(calls, {
      rename: () => Promise.reject(refused),
      rm: () => Promise.reject(busy),
    });
    await expect(writeFileWholeAsync(refusing, FILE, 'new')).rejects.toBe(refused);
    expect(await text(FILE)).toBe('old');
  });

  it('syncs the new bytes before they take the file’s place, and its folder after', async () => {
    const { calls, text } = held();
    const steps: string[] = [];
    const watched = withOwn<FileCalls>(
      holding(calls, (file, at) =>
        withOwn<OpenFile>(file, {
          sync: async () => {
            steps.push(`sync ${at}`);
            await file.sync();
          },
        }),
      ),
      {
        rename: async (from: string, to: string) => {
          steps.push(`rename ${from} to ${to}`);
          await calls.rename(from, to);
        },
      },
    );
    await onPlatform('darwin', () => writeFileWholeAsync(watched, FILE, 'new'));
    const temporary = steps[0]!.slice('sync '.length);
    expect(path.dirname(temporary)).toBe(DIR);
    expect(path.basename(temporary).startsWith('a.rtf.')).toBe(true);
    expect(temporary.endsWith(WRITING)).toBe(true);
    expect(steps).toEqual([`sync ${temporary}`, `rename ${temporary} to ${FILE}`, `sync ${DIR}`]);
    expect(await text(FILE)).toBe('new');
  });

  it('says the file is in place when its folder will not sync after', async () => {
    const { calls, text } = held();
    const failing = holding(calls, (file, at) =>
      at === DIR ? withOwn<OpenFile>(file, { sync: () => Promise.reject(eio) }) : file,
    );
    const writing = onPlatform('linux', () => writeFileWholeAsync(failing, FILE, 'new'));
    await expect(writing).rejects.toBeInstanceOf(FolderSyncError);
    await expect(writing).rejects.toMatchObject({
      message: `a.rtf is saved in ${DIR}, but scriv-tools could not sync its folder to the disk: EIO: i/o error, fsync.`,
      cause: eio,
    });
    expect(await text(FILE)).toBe('new');
    expect(await calls.readdir(DIR)).toEqual(['a.rtf']);
  });
});

/** What a write that ends with `failed` gives, and the refusals that it leaves. */
async function ending(failed: Error) {
  const refused: RefusedWrite[] = [];
  const isThere = await writtenOrRefused('a.md', () => Promise.reject(failed), refused);
  return { isThere, refused };
}

describe('one write of many', () => {
  it('says whether the file is written, and keeps what the system refused', async () => {
    const refused: RefusedWrite[] = [];
    expect(await writtenOrRefused('a.md', async () => {}, refused)).toBe(true);
    expect(refused).toEqual([]);
    expect(await ending(eio)).toEqual({
      isThere: false,
      refused: [{ file: 'a.md', failed: eio }],
    });
    const worded = new Error('a.md was not saved.', { cause: eio });
    expect(await ending(worded)).toEqual({
      isThere: false,
      refused: [{ file: 'a.md', failed: worded }],
    });
  });

  it('counts a file as written whose folder alone did not sync', async () => {
    const unsynced = new FolderSyncError('a.md is saved.', { cause: eio });
    expect(await ending(unsynced)).toEqual({
      isThere: true,
      refused: [{ file: 'a.md', failed: unsynced }],
    });
  });

  it('stops on what is no refusal of the system', async () => {
    await expect(ending(new Error('A fault.'))).rejects.toThrow('A fault.');
  });
});

describe('syncing a folder', () => {
  it('syncs it, and says what stopped it, as the system gave it', async () => {
    const { calls } = held();
    const synced: string[] = [];
    const watched = holding(calls, (file, at) => {
      synced.push(at);
      return file;
    });
    await onPlatform('darwin', () => syncFolderAsync(watched, DIR));
    expect(synced).toEqual([DIR]);
    const refusing = withOwn<FileCalls>(calls, {
      open: () => Promise.reject(notOnWindows),
    });
    await expect(onPlatform('linux', () => syncFolderAsync(refusing, DIR))).rejects.toThrow(
      notOnWindows,
    );
  });

  it('lets a file written whole on Windows be saved, its folder left unsynced', async () => {
    const { calls, text } = held();
    const opened: string[] = [];
    const noFolders = withOwn<FileCalls>(calls, {
      open: async (at: string, flags: 'r' | 'w') => {
        opened.push(at);
        if (at === DIR) {
          throw notOnWindows;
        }
        return calls.open(at, flags);
      },
    });
    await onPlatform('win32', () => syncFolderAsync(noFolders, DIR));
    await onPlatform('win32', () => writeFileWholeAsync(noFolders, FILE, 'new'));
    expect(opened).not.toContain(DIR);
    expect(await text(FILE)).toBe('new');
    expect(await calls.readdir(DIR)).toEqual(['a.rtf']);
  });
});
