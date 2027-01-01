import type { FileCalls } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { describe, expect, it } from 'vite-plus/test';
import { withOwn } from '../../test/held-calls.ts';
import { onPlatform } from '../../test/on-platform.ts';
import { FolderSyncError } from './folder-sync-error.ts';
import type { FileStep } from './file-step.ts';
import { memoryFiles } from './memory-files.ts';
import { makeSteps, stampsNow } from './save-steps.ts';
import { isThere } from './file-reads.ts';

const encoder = new TextEncoder();

/** A file system in memory with a project's folder, and the files in memory read from it. */
function held() {
  const calls = memoryFileSystem({
    '/p/a.rtf': 'old',
    '/p/gone.rtf': 'gone',
    '/p/Empty/x.txt': 'x',
    '/p/Kept/y.txt': 'y',
  }).promises;
  const files = memoryFiles([
    ['/p/a.rtf', encoder.encode('old')],
    ['/p/gone.rtf', encoder.encode('gone')],
    ['/p/Empty/x.txt', encoder.encode('x')],
    ['/p/Kept/y.txt', encoder.encode('y')],
  ]);
  return { calls, files };
}

/** A step that writes text to a file. */
const write = (file: string, text: string): FileStep => ({
  kind: 'write',
  file,
  bytes: encoder.encode(text),
});

const remove = (file: string): FileStep => ({ kind: 'remove', file });

const removeFolder = (folder: string): FileStep => ({ kind: 'removeFolder', folder });

/** Whether a path is on the file system. */
const there = (calls: FileCalls, at: string) =>
  calls.stat(at).then(
    () => true,
    () => false,
  );

describe('makeSteps', () => {
  it('makes each step on the file system, then in the files', async () => {
    const { calls, files } = held();
    const steps = [
      write('/p/New/b.rtf', 'new'),
      remove('/p/gone.rtf'),
      remove('/p/Empty/x.txt'),
      removeFolder('/p/Empty'),
      removeFolder('/p/Kept'),
      removeFolder('/p/Nowhere'),
    ];
    await makeSteps(files, calls, steps);
    expect(await calls.readFile('/p/New/b.rtf', 'utf8')).toBe('new');
    expect(await there(calls, '/p/gone.rtf')).toBe(false);
    expect(await there(calls, '/p/Empty')).toBe(false);
    expect(await calls.readFile('/p/Kept/y.txt', 'utf8')).toBe('y');
    expect([...files.all().keys()].toSorted()).toEqual([
      '/p/Kept/y.txt',
      '/p/New/b.rtf',
      '/p/a.rtf',
    ]);
  });

  it('makes the steps in the files alone with no file system', async () => {
    const { files } = held();
    const steps = [write('/p/a.rtf', 'new')];
    await makeSteps(files, undefined, steps);
    expect(new TextDecoder().decode(await files.promises.readFile('/p/a.rtf'))).toBe('new');
  });

  it('stops on a step that fails, and the files keep what the file system holds', async () => {
    const { calls, files } = held();
    const refused = Object.assign(new Error('EACCES: permission denied, rm'), { code: 'EACCES' });
    const refusing = withOwn<FileCalls>(calls, { rm: () => Promise.reject(refused) });
    const steps = [write('/p/a.rtf', 'new'), remove('/p/gone.rtf'), write('/p/later.rtf', 'later')];
    await expect(makeSteps(files, refusing, steps)).rejects.toBe(refused);
    expect(await calls.readFile('/p/a.rtf', 'utf8')).toBe('new');
    expect(new TextDecoder().decode(await files.promises.readFile('/p/a.rtf'))).toBe('new');
    expect(await isThere(files.promises, '/p/gone.rtf')).toBe(true);
    expect(await there(calls, '/p/later.rtf')).toBe(false);
  });

  it('makes a write in the files once it is in place, when its folder will not sync after', async () => {
    const { calls, files } = held();
    const eio = Object.assign(new Error('EIO: i/o error, open'), { code: 'EIO' });
    const unsynced = withOwn<FileCalls>(calls, {
      open: (at: string, flags: 'r' | 'w') =>
        flags === 'r' ? Promise.reject(eio) : calls.open(at, flags),
    });
    const steps = [write('/p/a.rtf', 'new'), write('/p/later.rtf', 'later')];
    const making = onPlatform('linux', () => makeSteps(files, unsynced, steps));
    await expect(making).rejects.toBeInstanceOf(FolderSyncError);
    expect(await calls.readFile('/p/a.rtf', 'utf8')).toBe('new');
    expect(new TextDecoder().decode(await files.promises.readFile('/p/a.rtf'))).toBe('new');
    expect(await isThere(files.promises, '/p/later.rtf')).toBe(false);
  });

  it('throws a failed removal of a folder that is not a folder left as it is', async () => {
    const { calls, files } = held();
    const refused = Object.assign(new Error('EACCES: permission denied, rmdir'), {
      code: 'EACCES',
    });
    const refusing = withOwn<FileCalls>(calls, { rmdir: () => Promise.reject(refused) });
    const steps = [removeFolder('/p/Kept')];
    await expect(makeSteps(files, refusing, steps)).rejects.toBe(refused);
  });

  it('writes a file that a call read for the first time while the save ran', async () => {
    const { calls } = held();
    const files = memoryFiles([], ['/p/a.rtf', '/p/gone.rtf'], {
      read: (file) => calls.readFile(file),
    });
    const reading = withOwn<FileCalls>(calls, {
      mkdir: async (folder: string, options?: { recursive?: boolean }) => {
        await files.promises.readFile('/p/a.rtf');
        await files.promises.readFile('/p/gone.rtf');
        return calls.mkdir(folder, options);
      },
    });
    const steps = [write('/p/a.rtf', 'new'), remove('/p/gone.rtf')];
    await makeSteps(files, reading, steps);
    expect(await calls.readFile('/p/a.rtf', 'utf8')).toBe('new');
    expect(new TextDecoder().decode(await files.promises.readFile('/p/a.rtf'))).toBe('new');
    expect(await isThere(files.promises, '/p/gone.rtf')).toBe(false);
    expect(files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });

  it('keeps an edit that comes while the save runs', async () => {
    const { calls, files } = held();
    const steps = [write('/p/a.rtf', 'new')];
    const planned = stampsNow(files);
    await files.writeAll([['/p/a.rtf', encoder.encode('newer')]]);
    await makeSteps(files, calls, steps, planned);
    expect(new TextDecoder().decode(await files.promises.readFile('/p/a.rtf'))).toBe('newer');
    expect([...files.takeChanges().written.keys()]).toEqual(['/p/a.rtf']);
  });
});
