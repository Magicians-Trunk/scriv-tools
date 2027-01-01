/** A copy of files in memory, whose memory file system takes in only what a call looks at. */
import { memoryFileSystem } from '@magicians/filesystem/memory';
import { describe, expect, it, vi } from 'vite-plus/test';
import { textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { isThere, isFolderThere } from './file-reads.ts';

// The memory file system, which a test counts the files put in.
vi.mock('@magicians/filesystem/memory', async (original) => {
  const memory = await original<typeof import('@magicians/filesystem/memory')>();
  return {
    ...memory,
    memoryFileSystem: vi.fn<typeof memory.memoryFileSystem>(memory.memoryFileSystem),
  };
});

const BYTES = textBytes('here');
const FILES = ['/p/a/one.txt', '/p/a/deep/two.txt', '/p/Z.txt', '/p/b.txt', 'near/c.txt', 'd.txt'];
const UNREAD = '/p/a/movie.mov';

const origin = { read: async () => textBytes('movie') };
const held = () =>
  memoryFiles(
    FILES.map((file) => [file, BYTES] as const),
    [[UNREAD, { size: 9, mtimeMs: 5 }]],
    origin,
  );

/** Paths of each kind: files, folders, what is not there, what is under a file, and other names. */
const PATHS = [
  ...FILES,
  UNREAD,
  '/p',
  '/p/a',
  '/p/a/deep',
  'near',
  '/',
  '',
  '.',
  '..',
  '/p/',
  '/p//a',
  '/p/./a',
  '/p/a/..',
  '/p/b.txt/',
  '/p/b.txt/under',
  '/p/b.txt/under/more',
  '/gone',
  '/gone/more',
  'gone',
  '../p',
  './near',
];

/** What a call gives, or how it is refused. */
async function outcome(call: () => unknown) {
  try {
    return { gives: await call() };
  } catch (refused) {
    const { code, path } = Object(refused);
    return { refused: String(refused), code, path };
  }
}

/** Each call that only looks, with what it says of a path. The times are when the memory was made. */
const LOOKS: Record<string, (files: MemoryFiles, at: string) => unknown> = {
  exists: (files, at) => isThere(files.promises, at),
  isDirectory: (files, at) => isFolderThere(files.promises, at),
  readFile: (files, at) => files.promises.readFile(at),
  readdir: (files, at) => files.promises.readdir(at),
  'readdir with kinds': async (files, at) =>
    (await files.promises.readdir(at, { withFileTypes: true })).map((entry) => [
      entry.name,
      entry.parentPath,
      entry.isFile(),
    ]),
  'readdir of all': async (files, at) =>
    (await files.promises.readdir(at, { withFileTypes: true, recursive: true })).map((entry) => [
      entry.name,
      entry.parentPath,
      entry.isDirectory(),
    ]),
  stat: async (files, at) => {
    const found = await files.promises.stat(at);
    return [found.isFile(), found.isDirectory(), found.size, found.mode];
  },
  lstat: async (files, at) => (await files.promises.lstat(at)).isFile(),
  access: (files, at) => files.promises.access(at),
  realpath: (files, at) => files.promises.realpath(at),
};

describe('a look at a copy', () => {
  it.each(Object.entries(LOOKS))('%s answers, or refuses, as the files do', async (_name, look) => {
    for (const at of PATHS) {
      const files = held();
      const asked = { at, ...(await outcome(() => look(files, at))) };
      expect({ at, ...(await outcome(() => look(held().copy(), at))) }).toEqual(asked);
      // After another look, the copy holds some files and not others.
      const looked = held().copy();
      await isThere(looked.promises, '/p/a/one.txt');
      expect({ at, ...(await outcome(() => look(looked, at))) }).toEqual(asked);
    }
  });

  it('is of the same stamps, files and unread files, with no change', async () => {
    const files = held();
    await files.writeAll([['/p/new.txt', BYTES]]);
    const copy = files.copy();
    expect(copy.stamps()).toEqual(files.stamps());
    expect(copy.all()).toEqual(files.all());
    expect(copy.unread()).toEqual(new Set([UNREAD]));
    expect(copy.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });
});

/** Everything that files hold: each path in their folders, with its bytes, and what is unread. */
async function standing(files: MemoryFiles) {
  const walk = async (folder: string): Promise<string[]> => {
    const found: string[] = [];
    for (const name of await files.promises.readdir(folder)) {
      const at = `${folder}/${name}`;
      found.push(at, ...((await isFolderThere(files.promises, at)) ? await walk(at) : []));
    }
    return found;
  };
  return {
    paths: [...(await walk('/p')), ...(await walk('near'))],
    bytes: new Map(files.all()),
    stamps: new Map(files.stamps()),
  };
}

/** Each change that one side can make, which the other never shows. */
const CHANGES: Record<string, (files: MemoryFiles) => unknown> = {
  'an edit': (files) => files.writeAll([['/p/b.txt', textBytes('edited')]]),
  'a file added': (files) => files.writeAll([['/p/a/new/three.txt', BYTES]]),
  'a file removed': (files) => files.writeAll([['/p/a/deep/two.txt', undefined]]),
  'a file taken in': (files) => files.takeIn('/p/b.txt', textBytes('theirs')),
  'a file gone outside': (files) => files.takeIn('/p/b.txt', undefined),
  'a folder moved': (files) => files.promises.rename('/p/a/deep', '/p/moved'),
  'a file in place of a folder': async (files) => {
    await files.writeAll([['/p/a/deep/two.txt', undefined]]);
    await files.writeAll([['/p/a/deep', BYTES]]);
  },
};

/** Whether the copy built its memory file system before the change, or builds it after. */
const BUILDS = [
  ['before', (copy: MemoryFiles) => void copy.promises.chmod('/p/b.txt', 0o600)],
  ['after', () => {}],
] as const;

describe.each(BUILDS)('files whose copy has all of them %s the change', (_when, build) => {
  it.each(Object.entries(CHANGES))('keep %s out of the copy', async (_what, change) => {
    const files = held();
    const was = await standing(held().copy());
    const copy = files.copy();
    const stamps = new Map(files.stamps());
    build(copy);
    await change(files);
    expect(await standing(copy)).toEqual({ ...was, stamps });
    expect(copy.takeChanges().written.size).toBe(0);
  });

  it.each(Object.entries(CHANGES))('stay as they are at %s in the copy', async (_what, change) => {
    const files = held();
    const was = await standing(files);
    const copy = files.copy();
    build(copy);
    await change(copy);
    expect(await standing(files)).toEqual(was);
    const alone = held();
    await change(alone);
    expect((await standing(copy)).paths).toEqual((await standing(alone)).paths);
    expect([...copy.takeChanges().written.keys()]).toEqual([...alone.takeChanges().written.keys()]);
  });

  it('go back to a checkpoint, and the copy stays as it was made', async () => {
    const files = held();
    const first = await standing(files);
    const goBack = files.checkpoint();
    await files.writeAll([['/p/b.txt', textBytes('tried')]]);
    await files.writeAll([['/p/a/one.txt', undefined]]);
    const copy = files.copy();
    const tried = await standing(files);
    build(copy);
    goBack();
    expect(await standing(copy)).toEqual(tried);
    expect(await standing(files)).toEqual(first);
  });

  it('share a first read with the copy, which is no change to either', async () => {
    const files = held();
    const copy = files.copy();
    build(copy);
    const stamps = new Map(copy.stamps());
    await files.promises.readFile(UNREAD);
    expect([copy.unread().size, await copy.promises.readFile(UNREAD)]).toEqual([
      0,
      textBytes('movie'),
    ]);
    expect(copy.stamps()).toEqual(stamps);
    expect(copy.takeChanges().written.size).toBe(0);
  });
});

/** A copy of many files, and the files that it puts in its memory file system from here on. */
function copied() {
  const many = memoryFiles(
    Array.from({ length: 200 }, (_, at) => [`/p/${at}/text.rtf`, BYTES] as const),
  );
  const copy = many.copy();
  const { sync } = vi.mocked(memoryFileSystem).mock.results.at(-1)!.value;
  return { copy, put: vi.spyOn(sync, 'writeFileSync') };
}

/** The memory file system that the last files made keep their contents in. */
const lastSystem = () => vi.mocked(memoryFileSystem).mock.results.at(-1)!.value;

describe('the contents of the files', () => {
  it("are in the file layer's memory file system, as the bytes given, with no copy of them", async () => {
    const files = memoryFiles([['/p/a.txt', BYTES]], [UNREAD], origin);
    const { sync, promises } = lastSystem();
    expect(await promises.readFile('/absolute/p/a.txt', 'utf8')).toBe('here');
    expect(sync.heldBytesSync('/absolute/p/a.txt').buffer).toBe(BYTES.buffer);
    const edit = textBytes('edited');
    await files.writeAll([['/p/a.txt', edit]]);
    expect(sync.readFileSync('/absolute/p/a.txt', 'utf8')).toBe('edited');
    expect(sync.heldBytesSync('/absolute/p/a.txt').buffer).toBe(edit.buffer);
    await files.promises.readFile(UNREAD);
    expect(sync.readFileSync(`/absolute${UNREAD}`, 'utf8')).toBe('movie');
  });

  it('are the same bytes in a copy, which keeps them as the files change', async () => {
    const files = memoryFiles([['/p/a.txt', BYTES]]);
    const copy = files.copy();
    const { sync } = lastSystem();
    await copy.promises.chmod('/p/a.txt', 0o600);
    expect(sync.heldBytesSync('/absolute/p/a.txt').buffer).toBe(BYTES.buffer);
    await files.promises.appendFile('/p/a.txt', ' and more');
    expect(sync.readFileSync('/absolute/p/a.txt', 'utf8')).toBe('here');
    expect(await files.promises.readFile('/p/a.txt', 'utf8')).toBe('here and more');
  });
});

/** The memory of each array of bytes that a value reaches, by its properties and what it holds. */
function memoryIn(value: unknown, seen = new Set<unknown>()): Set<ArrayBufferLike> {
  const memory = new Set<ArrayBufferLike>();
  const left = [value];
  while (left.length > 0) {
    const each = left.pop();
    if (typeof each !== 'object' || each === null || seen.has(each)) {
      continue;
    }
    seen.add(each);
    if (ArrayBuffer.isView(each)) {
      memory.add(each.buffer);
    } else {
      const entries = each instanceof Map || each instanceof Set ? [...each.entries()].flat() : [];
      left.push(...Object.values(each), ...entries);
    }
  }
  return memory;
}

describe('copies made between edits', () => {
  it('keep what a file held once for each copy, however many edits follow', async () => {
    const files = memoryFiles([['/p/a.txt', textBytes('0')]]);
    const copies: MemoryFiles[] = [];
    const kept: number[] = [];
    for (const edits of [1, 200, 200]) {
      copies.push(files.copy());
      for (let edit = 1; edit <= edits; edit += 1) {
        await files.writeAll([['/p/a.txt', textBytes(`${copies.length}.${edit}`)]]);
      }
      files.takeChanges();
      kept.push(memoryIn(copies).size);
    }
    // Each copy adds the one array that it reads. The files' own array is the other.
    expect([kept[1]! - kept[0]!, kept[2]! - kept[1]!]).toEqual([1, 1]);
    const texts = copies.map((copy) => copy.promises.readFile('/p/a.txt', 'utf8'));
    expect(await Promise.all(texts)).toEqual(['0', '1.1', '2.200']);
  });

  it('each keep what the files held when it was made, and so does a copy of a copy', async () => {
    const files = memoryFiles([
      ['/p/a.txt', textBytes('one')],
      ['/p/b.txt', BYTES],
    ]);
    const first = files.copy();
    await files.writeAll([['/p/a.txt', textBytes('two')]]);
    const second = files.copy();
    const again = first.copy();
    await files.writeAll([['/p/a.txt', undefined]]);
    await files.writeAll([['/p/a.txt', textBytes('three')]]);
    const texts = [first, again, second, files].map((each) =>
      each.promises.readFile('/p/a.txt', 'utf8'),
    );
    expect(await Promise.all(texts)).toEqual(['one', 'one', 'two', 'three']);
    expect(await again.promises.readFile('/p/b.txt', 'utf8')).toBe('here');
  });
});

describe('a copy of many files', () => {
  it('puts in only what each call looks at, and one entry of a folder that is only there', async () => {
    const { copy, put } = copied();
    expect([
      await isThere(copy.promises, '/p/7/text.rtf'),
      await isThere(copy.promises, '/p/7/notes.rtf'),
    ]).toEqual([true, false]);
    expect(await copy.promises.readdir('/p/8')).toEqual(['text.rtf']);
    expect(await isFolderThere(copy.promises, '/p')).toBe(true);
    expect(put.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('puts every file in once, before its first change', async () => {
    const { copy, put } = copied();
    await isThere(copy.promises, '/p/7/text.rtf');
    await copy.writeAll([['/p/new.rtf', BYTES]]);
    await copy.writeAll([['/p/newer.rtf', BYTES]]);
    expect(put).toHaveBeenCalledTimes(202);
  });
});
