import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { takeMachineLock } from './machine-lock.ts';

vi.unmock('./machine-lock.ts');

/** The sockets of a made-up computer: the folder that holds them, and who listens on each. */
const machine = vi.hoisted(() => ({
  /** The names in the folder, each with the socket that made it. None listens on one that a crash left. */
  files: new Map<string, { owner?: EventEmitter | undefined }>(),
  /** The pipes that an owner has. */
  pipes: new Map<string, EventEmitter>(),
  /** The processes that run. */
  running: new Set<number>(),
  /** How long `ps` says that a process runs. It knows no other process. */
  runsFor: new Map<number, string>(),
  /** When each socket was made, or now. */
  made: new Map<string, number>(),
  /** The code that a connection to a path gives, in place of what the owner would. */
  refuses: new Map<string, string>(),
  /** Paths that a connection to never answers. */
  silent: new Set<string>(),
  /** What the look at the folder gives. */
  folder: { uid: 501, mode: 0o40700, isDirectory: (): boolean => true },
  /** Each path that a call removed. */
  removed: [] as string[],
  /** Runs right after a socket gets its name in the folder. */
  named: undefined as (() => void) | undefined,
  /** What stops a call of the file system, by the call's name. */
  fails: new Map<string, Error>(),
  /** The longest path that a socket took. */
  longest: 0,
}));

/** The name of the file or the pipe at a path. */
const nameIn = (at: string) => at.split('/').at(-1)!;

/** Whether a path is a pipe of Windows. */
const isPipe = (at: string) => at.startsWith('\\\\');

/** Who listens at a path. */
const ownerAt = (at: string) =>
  isPipe(at) ? machine.pipes.get(at) : machine.files.get(nameIn(at))?.owner;

const coded = (code: string) => Object.assign(new Error(code), { code });

/** The most bytes in the path of a socket on macOS, without the zero at its end. */
const MOST_BYTES = 103;

// A user id with no entry in the list of users, as in a container that runs as one.
vi.mock('node:os', async (original) => ({
  ...(await original<typeof import('node:os')>()),
  userInfo() {
    throw coded('ERR_SYSTEM_ERROR');
  },
}));

vi.mock('node:child_process', () => ({
  execFile(_ps: string, args: string[], then: (failed: Error | null, written: string) => void) {
    const time = machine.runsFor.get(Number(args.at(-1)));
    queueMicrotask(() => then(time === undefined ? coded('ENOENT') : null, `${time}\n`));
  },
}));

vi.mock('node:fs/promises', () => {
  const calls = {
    async mkdir() {},
    lstat: async () => machine.folder,
    stat: async (at: string) => ({ mtimeMs: machine.made.get(nameIn(at)) ?? Date.now() }),
    readdir: async () => [...machine.files.keys()],
    async rename(from: string, to: string) {
      machine.files.set(nameIn(to), machine.files.get(nameIn(from))!);
      machine.files.delete(nameIn(from));
      const then = machine.named;
      machine.named = undefined;
      then?.();
    },
    async rm(at: string) {
      machine.removed.push(at);
      machine.files.delete(nameIn(at));
    },
  };
  return Object.fromEntries(
    Object.entries(calls).map(([name, call]) => [
      name,
      async (...given: [string, string]) => {
        const failed = machine.fails.get(name);
        if (failed) {
          throw failed;
        }
        return await call(...given);
      },
    ]),
  );
});

vi.mock('node:net', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  /** One end of a connection, whose close the other end hears of. */
  class End extends Emitter {
    other: End | undefined;
    closed = false;
    resume() {
      return this;
    }
    destroy() {
      if (!this.closed) {
        this.closed = true;
        queueMicrotask(() => {
          this.emit('close');
          this.other?.destroy();
        });
      }
    }
  }
  return {
    connect(at: string) {
      const here = new End();
      queueMicrotask(() => {
        const owner = ownerAt(at);
        const isThere = isPipe(at) ? owner : machine.files.has(nameIn(at));
        const code = machine.refuses.get(nameIn(at));
        if (machine.silent.has(at)) {
          return;
        }
        if (code || !owner) {
          here.closed = true;
          here.emit('error', coded(code ?? (isThere ? 'ECONNREFUSED' : 'ENOENT')));
          return;
        }
        const there = new End();
        [here.other, there.other] = [there, here];
        owner.emit('guest', there);
        here.emit('connect');
      });
      return here;
    },
    createServer(hears: (guest: End) => void) {
      const server = Object.assign(new Emitter(), {
        listen(at: string, up: () => void) {
          queueMicrotask(() => {
            machine.longest = Math.max(machine.longest, at.length);
            if (at.length > MOST_BYTES) {
              server.emit('error', coded('EINVAL'));
              return;
            }
            const failed = machine.fails.get('listen');
            if (failed && !isPipe(at)) {
              server.emit('error', failed);
              return;
            }
            if (isPipe(at)) {
              if (failed || machine.pipes.has(at)) {
                server.emit('error', failed ?? coded('EADDRINUSE'));
                return;
              }
              machine.pipes.set(at, server);
            } else {
              machine.files.set(nameIn(at), { owner: server });
            }
            up();
          });
        },
        close(done: () => void) {
          for (const [at, owner] of machine.pipes) {
            if (owner === server) {
              machine.pipes.delete(at);
            }
          }
          for (const file of machine.files.values()) {
            if (file.owner === server) {
              file.owner = undefined;
            }
          }
          done();
        },
      });
      server.on('guest', hears);
      return server;
    },
  };
});

const NAME = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const FOLDER = '/tmp/scriv-tools-501';

/** Takes the lock, which is free. */
async function taken(patience = 1000) {
  const lock = await takeMachineLock(NAME, patience);
  if ('busy' in lock) {
    throw new Error(`busy: ${lock.busy.pid}`);
  }
  return lock;
}

/** The names of the sockets that the folder shows. */
const shown = () => [...machine.files.keys()];

/** Runs each timer until some work ends, and gives what the work gives. */
async function ended<T>(work: Promise<T>): Promise<T> {
  const state = { isDone: false };
  const done = () => {
    state.isDone = true;
  };
  work.then(done, done);
  while (!state.isDone) {
    await vi.advanceTimersByTimeAsync(10);
  }
  return await work;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
  vi.spyOn(process, 'getuid').mockReturnValue(501);
  vi.spyOn(process, 'kill').mockImplementation((pid) => {
    if (pid === 77) {
      throw coded('EPERM');
    }
    if (pid !== process.pid && !machine.running.has(pid)) {
      throw coded('ESRCH');
    }
    return true;
  });
  machine.files.clear();
  machine.pipes.clear();
  machine.running.clear();
  machine.runsFor.clear();
  machine.made.clear();
  machine.refuses.clear();
  machine.silent.clear();
  machine.fails.clear();
  machine.removed.length = 0;
  machine.named = undefined;
  machine.longest = 0;
  machine.folder = { uid: 501, mode: 0o40700, isDirectory: () => true };
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the lock of a computer on macOS and Linux', () => {
  it('is a socket that shows its process, and goes with the lock', async () => {
    const lock = await taken();
    expect(shown()).toEqual([expect.stringMatching(`^${NAME}-${process.pid}-[0-9a-f]{8}$`)]);
    await lock.release();
    expect(shown()).toEqual([]);
  });

  it('has a path that fits a socket of macOS, with the longest user and process', async () => {
    await taken();
    const { length } = `${FOLDER}/.${NAME}-${process.pid}-01234567`;
    expect(machine.longest).toBe(length);
    expect(length + '4294967295'.length + '4194304'.length).toBeLessThan(MOST_BYTES);
  });

  it('comes to the second once the first lets go', async () => {
    const first = await taken();
    const second = taken();
    let isTaken = false;
    void second.then(() => {
      isTaken = true;
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(isTaken).toBe(false);
    await first.release();
    await (await ended(second)).release();
    expect(shown()).toEqual([]);
  });

  it('stays busy for one that waits no longer, and says which process has it', async () => {
    await taken();
    expect(await ended(takeMachineLock(NAME, 300))).toEqual({ busy: { pid: process.pid } });
    expect(shown()).toHaveLength(1);
  });

  it('waits as long as it takes where the patience has no end', async () => {
    const first = await taken();
    const second = taken(Infinity);
    await vi.advanceTimersByTimeAsync(3_600_000);
    await first.release();
    await (await ended(second)).release();
    expect(shown()).toEqual([]);
  });

  it('goes to one alone where many ask at once', async () => {
    let holders = 0;
    let most = 0;
    async function turn() {
      const lock = await taken(Infinity);
      holders += 1;
      most = Math.max(most, holders);
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
      holders -= 1;
      await lock.release();
    }
    await ended(Promise.all(Array.from({ length: 8 }, turn)));
    expect(most).toBe(1);
    expect(shown()).toEqual([]);
  });

  it('steps back where another one claims at the same moment', async () => {
    machine.named = () => machine.files.set(`${NAME}-9-00000000`, { owner: new EventEmitter() });
    expect(await ended(takeMachineLock(NAME, 0))).toEqual({ busy: { pid: 9 } });
    expect(shown()).toEqual([`${NAME}-9-00000000`]);
  });

  it('removes what a crash left, once the process is gone', async () => {
    machine.files.set(`${NAME}-8-00000000`, {});
    machine.files.set(`.${NAME}-8-00000001`, {});
    machine.files.set('another-8-00000000', {});
    await taken();
    expect(machine.removed).toEqual([
      `${FOLDER}/${NAME}-8-00000000`,
      `${FOLDER}/.${NAME}-8-00000001`,
    ]);
    expect(shown()).toContain('another-8-00000000');
  });

  it.each([8, 77])(
    'keeps the lock of a stopped process %i on macOS, which refuses once its queue is full',
    async (pid) => {
      machine.running.add(8);
      machine.files.set(`${NAME}-${pid}-00000000`, {});
      machine.files.set(`.${NAME}-${pid}-00000001`, {});
      expect(await ended(takeMachineLock(NAME, 250))).toEqual({ busy: { pid } });
      expect(machine.removed).toEqual([]);
    },
  );

  it.each([
    [8, '00:01'],
    [77, '01:00:00'],
    [8, '1-02:03:04'],
  ])(
    'removes what a killed process left once another program got its number, %i, %s ago',
    async (pid, runsFor) => {
      const [shownName, hidden] = [`${NAME}-${pid}-00000000`, `.${NAME}-${pid}-00000001`];
      for (const file of [shownName, hidden]) {
        machine.files.set(file, {});
        machine.made.set(file, Date.now() - 2 * 24 * 60 * 60 * 1000);
      }
      machine.running.add(8);
      machine.runsFor.set(pid, runsFor);
      await (await taken()).release();
      expect(shown()).toEqual([]);
    },
  );

  it.each(['05:00', 'no time'])(
    'keeps the lock of a process that started before its socket, or at no time known: %s',
    async (runsFor) => {
      const file = `${NAME}-8-00000000`;
      machine.files.set(file, {});
      machine.made.set(file, Date.now() - 60_000);
      machine.running.add(8);
      machine.runsFor.set(8, runsFor);
      expect(await ended(takeMachineLock(NAME, 250))).toEqual({ busy: { pid: 8 } });
      expect(shown()).toEqual([file]);
    },
  );

  it('takes a refusal for the proof on Linux, where another process can have the number', async () => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    machine.running.add(8);
    machine.files.set(`${NAME}-8-00000000`, {});
    await taken();
    expect(machine.removed).toEqual([`${FOLDER}/${NAME}-8-00000000`]);
  });

  it('counts an owner with a full queue on Linux as one that lives', async () => {
    machine.files.set(`${NAME}-8-00000000`, {});
    machine.refuses.set(`${NAME}-8-00000000`, 'EAGAIN');
    expect(await ended(takeMachineLock(NAME, 250))).toEqual({ busy: { pid: 8 } });
    expect(machine.removed).toEqual([]);
  });

  it('passes over a socket that went between the list and the look', async () => {
    machine.files.set(`${NAME}-8-00000000`, {});
    machine.refuses.set(`${NAME}-8-00000000`, 'ENOENT');
    await taken();
    expect(machine.removed).toEqual([]);
  });

  it('gives an owner that answers nothing until the time is over', async () => {
    const file = `${NAME}-8-00000000`;
    machine.files.set(file, {});
    machine.silent.add(`${FOLDER}/${file}`);
    expect(await ended(takeMachineLock(NAME, 250))).toEqual({ busy: { pid: 8 } });
  });

  it('tells what stopped a look, and leaves no socket', async () => {
    const file = `${NAME}-8-00000000`;
    machine.named = () => machine.files.set(file, {});
    machine.refuses.set(file, 'EACCES');
    await expect(takeMachineLock(NAME, 250)).rejects.toThrow('EACCES');
    expect(shown()).toEqual([file]);
  });

  it('tells what stopped the name of its socket', async () => {
    machine.fails.set('rename', coded('EIO'));
    await expect(takeMachineLock(NAME, 250)).rejects.toThrow(
      'scriv-tools could not make the lock that keeps two programs from one project, in /tmp, so it did not write the project. The system gave the code EIO. Correct what it names. Then try again.',
    );
  });

  it.each([
    ['EROFS', 'That disk can only be read.'],
    ['ENOSPC', 'That disk is full. Make room on it.'],
    ['EPERM', 'This program is not allowed to write there.'],
  ])('says in plain words why the system makes no socket: %s', async (code, words) => {
    machine.fails.set('listen', coded(code));
    const stopped = await takeMachineLock(NAME, 250).catch((failed: unknown) => failed);
    expect(stopped).toMatchObject({ message: expect.stringContaining(words), cause: { code } });
    expect(shown()).toEqual([]);
  });

  it('lets go also where its file stays', async () => {
    const lock = await taken();
    machine.fails.set('rm', coded('EIO'));
    await lock.release();
    machine.fails.clear();
    // The name of this process stays in the file, and it runs, so on macOS only its end frees it.
    vi.spyOn(process, 'platform', 'get').mockReturnValue('linux');
    await taken();
    expect(shown()).toHaveLength(1);
  });

  it('uses the folder that is there', async () => {
    machine.fails.set('mkdir', coded('EEXIST'));
    await (await taken()).release();
    machine.fails.set('mkdir', coded('EROFS'));
    await expect(takeMachineLock(NAME, 0)).rejects.toThrow('That disk can only be read.');
  });

  it.each([
    ['another user has', { uid: 502, mode: 0o40700, isDirectory: () => true }],
    ['others can write to', { uid: 501, mode: 0o40770, isDirectory: () => true }],
    ['is a link', { uid: 501, mode: 0o120700, isDirectory: () => false }],
  ])('refuses a folder that %s', async (_what, folder) => {
    machine.folder = folder;
    await expect(takeMachineLock(NAME, 0)).rejects.toThrow(
      `${FOLDER} has to be a folder that only you can use`,
    );
    expect(shown()).toEqual([]);
  });
});

describe('the lock of a computer on Windows', () => {
  beforeEach(() => {
    vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
  });

  it('is a pipe that one owner has, and the second waits for', async () => {
    const first = await taken();
    expect([...machine.pipes.keys()]).toEqual([`\\\\.\\pipe\\scriv-tools-${NAME}`]);
    expect(await ended(takeMachineLock(NAME, 100))).toEqual({ busy: { pid: undefined } });
    const second = taken();
    await vi.advanceTimersByTimeAsync(100);
    await first.release();
    await (await ended(second)).release();
    expect(machine.files.size).toBe(0);
  });

  it('asks again where the pipe went before the look', async () => {
    machine.fails.set('listen', coded('EADDRINUSE'));
    const lock = taken();
    await vi.advanceTimersByTimeAsync(50);
    machine.fails.clear();
    await ended(lock);
    expect(machine.pipes.size).toBe(1);
  });

  it('tells what else stopped the pipe', async () => {
    machine.fails.set('listen', coded('EACCES'));
    await expect(takeMachineLock(NAME, 100)).rejects.toThrow(
      'as a named pipe, so it did not write the project. This program is not allowed to write there.',
    );
  });
});
