/**
 * The batches of a save's writes: what goes in one, the order of their steps, and what a crash, a
 * failure or another app's change at any point leaves.
 */
import type { FileCalls, OpenFile } from '@magicians/filesystem/file-calls';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import * as path from 'pathe';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { withOwn } from '../../test/held-calls.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { FolderSyncError } from './folder-sync-error.ts';
import { openProject } from './open-project.ts';
import { flatten } from './project.ts';
import { saveProject } from './save.ts';
import { WRITING } from './sitting-files.ts';
import { BATCH_BYTES, BATCH_FILES, batchesOf, writeBatch } from './write-batch.ts';
import type { WriteStep } from './write-batch.ts';

// A folder syncs on every system but Windows, which the tests may run on.
beforeEach(() => {
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
  return () => void vi.restoreAllMocks();
});

/** A write of a file of so many bytes. */
const write = (file: string, text = 'new'): WriteStep => ({
  kind: 'write',
  file,
  bytes: new TextEncoder().encode(text),
});

/** The files of each batch. */
const filesOf = (batches: ReturnType<typeof batchesOf>) =>
  batches.map((batch) => batch.map((step) => ('file' in step ? step.file : step.folder)));

describe('the batches of a save', () => {
  it('hold writes in a row, and leave each other step alone', () => {
    const steps = [
      write('/p/a'),
      write('/p/b'),
      { kind: 'remove' as const, file: '/p/c' },
      write('/p/d'),
      { kind: 'removeFolder' as const, folder: '/p/e' },
    ];
    expect(filesOf(batchesOf(steps))).toEqual([['/p/a', '/p/b'], ['/p/c'], ['/p/d'], ['/p/e']]);
    expect(batchesOf([])).toEqual([]);
  });

  it('end at their most files, and at their most bytes', () => {
    const many = Array.from({ length: BATCH_FILES + 1 }, (_, at) => write(`/p/${at}`));
    expect(batchesOf(many).map(({ length }) => length)).toEqual([BATCH_FILES, 1]);
    const half = { ...write('/p/a'), bytes: new Uint8Array(BATCH_BYTES / 2) };
    const steps = [half, { ...half, file: '/p/b' }, write('/p/c')];
    expect(filesOf(batchesOf(steps))).toEqual([['/p/a', '/p/b'], ['/p/c']]);
  });

  it('start again at the project file, after the snapshots, and at a file written twice', () => {
    const snapshots = ['/p/Snapshots/A.snapshots/1.rtf', '/p/Snapshots/B.snapshots/1.rtf'];
    const steps = [...snapshots, '/p/a.rtf', '/p/b.rtf', '/p/A.rtf', '/p/P.scrivx'];
    expect(filesOf(batchesOf(steps.map((file) => write(file))))).toEqual([
      snapshots,
      ['/p/a.rtf', '/p/b.rtf'],
      ['/p/A.rtf'],
      ['/p/P.scrivx'],
    ]);
  });
});

/** A file system in memory with a folder that holds one file, and each change made to it, in order. */
function held() {
  const calls = memoryFileSystem({ '/p/a': 'old' }).promises;
  const log: string[] = [];
  const watched = withOwn<FileCalls>(calls, {
    open: async (at: string, flags: 'r' | 'w') => {
      const file = await calls.open(at, flags);
      return withOwn<OpenFile>(file, {
        sync: async () => {
          log.push(`sync ${at}`);
          await file.sync();
        },
      });
    },
    rename: async (from: string, to: string) => {
      log.push(`move ${to}`);
      await calls.rename(from, to);
    },
  });
  return { calls, watched, log, text: (file: string) => calls.readFile(file, 'utf8') };
}

/** Every file of a file system under a folder, by its path, as text. */
async function allUnder(calls: FileCalls, folder: string) {
  const entries = await calls.readdir(folder, { withFileTypes: true, recursive: true });
  const found = new Map<string, string>();
  for (const entry of entries) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      found.set(file, await calls.readFile(file, 'utf8'));
    }
  }
  return found;
}

const STEPS = [write('/p/a'), write('/p/New/Deep/b'), write('/p/New/Deep/c')];

describe('a batch of writes', () => {
  it('syncs each file before the first move, and each folder that changed once after the last', async () => {
    const { calls, watched, log } = held();
    const landed: string[] = [];
    await writeBatch(watched, STEPS, ({ file }) => landed.push(file));
    const moves = STEPS.map(({ file }) => `move ${file}`);
    const at = log.indexOf(moves[0]!);
    expect(log.slice(0, at)).toHaveLength(STEPS.length);
    expect(log.slice(0, at).every((each) => each.endsWith(WRITING))).toBe(true);
    expect(log.slice(at, at + moves.length)).toEqual(moves);
    expect(log.slice(at + moves.length).toSorted()).toEqual([
      'sync /p',
      'sync /p/New',
      'sync /p/New/Deep',
    ]);
    expect(landed).toEqual(STEPS.map(({ file }) => file));
    expect(await allUnder(calls, '/p')).toEqual(new Map(landed.map((file) => [file, 'new'])));
  });

  it('leaves every file as it was, and no temporary file, where a write or a sync fails', async () => {
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    for (const failing of ['writeFile', 'sync'] as const) {
      const { calls } = held();
      let closed = 0;
      const filling = withOwn<FileCalls>(calls, {
        open: async (at: string, flags: 'r' | 'w') => {
          const file = await calls.open(at, flags);
          return withOwn<OpenFile>(file, {
            ...(path.basename(at).startsWith('c') ? { [failing]: () => Promise.reject(full) } : {}),
            close: async () => {
              closed += 1;
              await file.close();
            },
          });
        },
      });
      await expect(writeBatch(filling, STEPS, () => {})).rejects.toBe(full);
      expect(await allUnder(calls, '/p')).toEqual(new Map([['/p/a', 'old']]));
      expect(closed).toBe(STEPS.length);
    }
  });

  it('stops before the first move where another app changed a file meanwhile', async () => {
    const { calls, watched } = held();
    let synced = 0;
    const meanwhile = withOwn<FileCalls>(watched, {
      open: async (at: string, flags: 'r' | 'w') => {
        const file = await watched.open(at, flags);
        return withOwn<OpenFile>(file, {
          sync: async () => {
            await file.sync();
            synced += 1;
            if (synced === STEPS.length) {
              await calls.writeFile('/p/New/Deep/c', 'from another app');
            }
          },
        });
      },
    });
    await expect(writeBatch(meanwhile, STEPS, () => {})).rejects.toThrow(
      '/p/New/Deep/c changed on the disk during the save.',
    );
    expect(await allUnder(calls, '/p')).toEqual(
      new Map([
        ['/p/a', 'old'],
        ['/p/New/Deep/c', 'from another app'],
      ]),
    );
  });

  it('writes over no file that another app changed between two moves', async () => {
    const { calls, watched, log } = held();
    const landed: string[] = [];
    const meanwhile = withOwn<FileCalls>(watched, {
      rename: async (from: string, to: string) => {
        await watched.rename(from, to);
        await calls.writeFile('/p/New/Deep/c', 'from another app');
      },
    });
    const writing = writeBatch(meanwhile, [STEPS[0]!, STEPS[2]!], ({ file }) => landed.push(file));
    await expect(writing).rejects.toThrow('/p/New/Deep/c changed on the disk');
    expect(landed).toEqual(['/p/a']);
    expect(log).toContain('sync /p');
    expect(await allUnder(calls, '/p')).toEqual(
      new Map([
        ['/p/a', 'new'],
        ['/p/New/Deep/c', 'from another app'],
      ]),
    );
  });

  it('says what stopped it where the look at a file fails', async () => {
    const { calls } = held();
    const refused = Object.assign(new Error('EACCES: permission denied, stat'), { code: 'EACCES' });
    const refusing = withOwn<FileCalls>(calls, { stat: () => Promise.reject(refused) });
    await expect(writeBatch(refusing, STEPS, () => {})).rejects.toBe(refused);
    expect(await allUnder(calls, '/p')).toEqual(new Map([['/p/a', 'old']]));
  });

  it('says what stopped it, whatever its clean-up then meets', async () => {
    const { calls } = held();
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    const busy = Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    const stuck = withOwn<FileCalls>(calls, {
      rm: () => Promise.reject(busy),
      open: async (at: string, flags: 'r' | 'w') =>
        withOwn<OpenFile>(await calls.open(at, flags), {
          sync: () => Promise.reject(full),
          close: () => Promise.reject(busy),
        }),
    });
    await expect(writeBatch(stuck, STEPS, () => {})).rejects.toBe(full);
    const refused = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    const refusing = withOwn<FileCalls>(calls, {
      rename: async (from: string, to: string) => {
        if (to !== '/p/a') {
          throw refused;
        }
        await calls.rename(from, to);
      },
      open: (at: string, flags: 'r' | 'w') =>
        flags === 'r' ? Promise.reject(busy) : calls.open(at, flags),
    });
    await expect(writeBatch(refusing, STEPS, () => {})).rejects.toBe(refused);
    expect(await calls.readFile('/p/a', 'utf8')).toBe('new');
  });

  it('says that the files are in place where a folder will not sync', async () => {
    const { calls } = held();
    const eio = Object.assign(new Error('EIO: i/o error, open'), { code: 'EIO' });
    const unsynced = withOwn<FileCalls>(calls, {
      open: (at: string, flags: 'r' | 'w') =>
        flags === 'r' ? Promise.reject(eio) : calls.open(at, flags),
    });
    const landed: string[] = [];
    const writing = writeBatch(unsynced, STEPS, ({ file }) => landed.push(file));
    await expect(writing).rejects.toBeInstanceOf(FolderSyncError);
    expect(landed).toHaveLength(STEPS.length);
  });
});

/** The calls of a file system that change it, or wait for the disk. */
const CHANGES = ['mkdir', 'rename', 'rm', 'rmdir'] as const;

/**
 * A file system that stops at its change number `last`, as in a crash: that change and each call
 * after it fails, so nothing cleans up either. `count` gives how many changes came.
 */
function crashing(calls: FileCalls, last: number) {
  const crashed = new Error('The machine stopped.');
  let count = 0;
  const step = () => {
    count += 1;
    if (count > last) {
      throw crashed;
    }
  };
  const stepped = Object.fromEntries(
    CHANGES.map((name) => [
      name,
      async (...given: never[]) => {
        step();
        return await Reflect.apply(calls[name], calls, given);
      },
    ]),
  );
  const fileSystem = withOwn<FileCalls>(calls, {
    ...stepped,
    open: async (at: string, flags: 'r' | 'w') => {
      step();
      const file = await calls.open(at, flags);
      return withOwn<OpenFile>(file, {
        writeFile: async (data: Uint8Array | string) => {
          if (count === last) {
            await file.writeFile(data.slice(0, 1));
          }
          step();
          await file.writeFile(data);
        },
        sync: async () => {
          step();
          await file.sync();
        },
      });
    },
  });
  return { fileSystem, crashed, count: () => count };
}

describe('a save of many files', () => {
  const IDS = ['A', 'B', 'C', 'D'];
  const fixture = fixtureFiles({
    items: IDS.map((id) => ({ id, title: id, text: `Old words of ${id}` })),
  });
  /** The project on a file system of its own, as it was. */
  const onItsOwn = () =>
    memoryFileSystem(
      Object.fromEntries(
        [...fixture.files.all()].map(([file, bytes]) => [file, Buffer.from(bytes)]),
      ),
    ).promises;

  /** Saves new text in every item of a new copy of the project, which stops at a change. */
  async function saved(last: number) {
    const calls = onItsOwn();
    // Each save gives the project file the same IDs, so that its new bytes are the same every time.
    let ids = 0;
    vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      ids += 1;
      return `00000000-0000-4000-8000-${String(ids).padStart(12, '0')}`;
    });
    const { fileSystem, crashed, count } = crashing(calls, last);
    const project = await openProject(fixture.dir, fileSystem);
    const { documents } = await readForEditing(project);
    const edits = IDS.map((item) => ({
      item,
      edit: { kind: 'replace' as const, paragraph: 0, start: 0, end: 3, text: 'New' },
    }));
    const changes = { documents: await applyEdits(project, documents.promises, edits) };
    const stopped: unknown = await saveProject(project, {
      ...changes,
      now: new Date('2026-01-02T03:04:05Z'),
    }).then(
      () => undefined,
      (failed: unknown) => failed,
    );
    return { calls, stopped, crashed, count: count() };
  }

  it('leaves a project that opens, with each file old or new, wherever a crash stops it', async () => {
    const whole = await saved(Number.POSITIVE_INFINITY);
    expect(whole.stopped).toBeUndefined();
    const old = await allUnder(onItsOwn(), fixture.dir);
    const now = await allUnder(whole.calls, fixture.dir);
    const scrivx = [...old.keys()].find((file) => file.endsWith('.scrivx'))!;
    expect(now.get(scrivx)).not.toBe(old.get(scrivx));
    for (let last = 0; last < whole.count; last += 1) {
      const { calls, stopped } = await saved(last);
      expect(stopped).toBeInstanceOf(Error);
      const left = await allUnder(calls, fixture.dir);
      const inPlace = [...left].filter(([file]) => !file.endsWith(WRITING));
      expect(inPlace.map(([file]) => file).toSorted()).toEqual([...old.keys()].toSorted());
      for (const [file, text] of inPlace) {
        expect([old.get(file), now.get(file)]).toContain(text);
      }
      // Once the project file is the new one, so is every file that it names.
      const named = left.get(scrivx) === now.get(scrivx) ? now : new Map(inPlace);
      expect(new Map(inPlace)).toEqual(named);
      const project = await openProject(fixture.dir, calls);
      expect(flatten(project.binder).map(({ id }) => id)).toEqual(expect.arrayContaining(IDS));
      await saveProject(project, { removeLeftovers: true });
      const after = await allUnder(calls, fixture.dir);
      expect([...after.keys()].some((file) => file.endsWith(WRITING))).toBe(false);
    }
  });
});

/** The most bytes that a disk lets one name of a file or folder hold. */
const NAME_BYTES = 255;

/** What the system says of a name longer than it allows. */
const nameTooLong = () =>
  Object.assign(new Error('ENAMETOOLONG: name too long, open'), { code: 'ENAMETOOLONG' });

/** Refuses a file whose name is longer than a disk lets it be. */
function refuseLong(...files: string[]) {
  if (files.some((file) => Buffer.byteLength(path.basename(file)) > NAME_BYTES)) {
    throw nameTooLong();
  }
}

/** A file system in memory that refuses a name longer than a disk lets it be, as each disk does. */
function limitingNames(calls: FileCalls): FileCalls {
  return withOwn<FileCalls>(calls, {
    open: async (at: string, flags: 'r' | 'w') => {
      refuseLong(at);
      return await calls.open(at, flags);
    },
    rename: async (from: string, to: string) => {
      refuseLong(from, to);
      await calls.rename(from, to);
    },
  });
}

describe('a project with a long name', () => {
  it.each([['長い題名の小説のための原稿です第一部'], ['a'.repeat(93)]])(
    'saves new text, called %s',
    async (name) => {
      const dir = path.join(MEMORY_FOLDER, `${name}.scriv`);
      const fixture = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'Old words' }] }, dir);
      // Scrivener names a project's file after the project.
      const scrivx = path.join(dir, `${name}.scrivx`);
      const named = (file: string) => (file === path.join(dir, 'Fixture.scrivx') ? scrivx : file);
      const calls = memoryFileSystem(
        Object.fromEntries(
          [...fixture.files.all()].map(([file, bytes]) => [named(file), Buffer.from(bytes)]),
        ),
      ).promises;
      const project = await openProject(dir, limitingNames(calls));
      const { documents } = await readForEditing(project);
      const edit = { kind: 'replace' as const, paragraph: 0, start: 0, end: 3, text: 'New' };
      const changes = {
        documents: await applyEdits(project, documents.promises, [{ item: 'A', edit }]),
      };
      const { written } = await saveProject(project, changes);
      expect(written).toContain(scrivx);
      expect(await calls.readFile(path.join(dir, 'Files/Data/A/content.rtf'), 'utf8')).toContain(
        'New words',
      );
    },
  );
});
