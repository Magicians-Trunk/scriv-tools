/**
 * A lock between the processes of one person on one computer. It is a local socket, or a named pipe
 * on Windows, that the system closes when its owner ends. So no lock outlives a crash.
 *
 * On macOS and Linux each asker puts a socket under a name of its own in one folder, once it
 * listens, and then looks at the others there. It has the lock where no other one lives. Two that
 * ask at once see each other, since each is there before it looks, and both step back. No name comes
 * twice, so a file whose owner is gone can go, also where two processes remove it. On Windows the
 * system gives a pipe's name to one owner alone.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as path from 'node:path';

/**
 * The folder that holds each person's folder of sockets. It is the same for each process, which the
 * folder that TMPDIR names is not, and short: a socket's path has 103 bytes at most on macOS.
 */
const SHARED_FOLDER = '/tmp';

/** The mode of a folder that only its owner can use, and the bits of everyone else. */
const OWNER_ONLY = 0o700;
const OTHERS = 0o077;

/** How many random bytes tell apart the sockets of one process. */
const NAME_BYTES = 4;

/** How long to wait before the next look at an owner that takes no connection, in milliseconds. */
const LOOK_AGAIN = 100;

/** The longest wait after two asked at once: the first, which doubles each time, and the last. */
const FIRST_BACKOFF = 20;
const LAST_BACKOFF = 320;

/** A lock that this process has. */
export interface MachineLock {
  /** Lets go of the lock. */
  release: () => Promise<void>;
}

/** That another process kept the lock for as long as the asker would wait. */
export interface MachineLockBusy {
  /** The process that has the lock. None on Windows, where a pipe does not name it. */
  busy: { pid: number | undefined };
}

/** What a look at a socket finds: an open connection to its owner, or why there is none. */
type Knock = net.Socket | 'gone' | 'refused' | 'silent';

/** An owner that lives: its process, and the connection that ends when it lets go, if it took one. */
interface Rival {
  pid: number | undefined;
  socket: net.Socket | undefined;
}

/** What each error of a connection says of the owner of the socket. */
const KNOCKS: Readonly<Record<string, Exclude<Knock, net.Socket>>> = {
  ENOENT: 'gone',
  ECONNREFUSED: 'refused',
  // The owner lives, and its queue is full, or it closes the socket right now.
  EAGAIN: 'silent',
  EBUSY: 'silent',
  ECONNRESET: 'silent',
  ETIMEDOUT: 'silent',
};

const codeOf = (failed: unknown): string => String(Reflect.get(Object(failed), 'code'));

/** Waits some milliseconds. */
const wait = (time: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, time);
  });

/** Gives nothing, for an event or a failure that changes nothing. */
const ignored = (): undefined => undefined;

/** Runs `late` at a time, unless what it gives runs before. Without an end, nothing runs. */
function atTime(until: number, late: () => void): () => void {
  if (until === Infinity) {
    return ignored;
  }
  const timer = setTimeout(late, Math.max(until - Date.now(), 0));
  return () => clearTimeout(timer);
}

/** Tries to connect to a socket, until a time. */
function knock(at: string, until: number): Promise<Knock> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(at);
    const inTime = atTime(until, () => {
      socket.destroy();
      resolve('silent');
    });
    socket.once('connect', () => {
      inTime();
      resolve(socket.resume());
    });
    // The listener stays, since an owner that ends can break the connection.
    socket.on('error', (failed) => {
      inTime();
      const found = KNOCKS[codeOf(failed)];
      if (found === undefined) {
        reject(failed);
      } else {
        resolve(found);
      }
    });
  });
}

/** Waits until a rival lets go, and says whether it did in time. */
async function letsGo({ socket }: Rival, until: number): Promise<boolean> {
  if (socket === undefined) {
    await wait(LOOK_AGAIN);
    return Date.now() < until;
  }
  return await new Promise((resolve) => {
    const inTime = atTime(until, () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('close', () => {
      inTime();
      resolve(true);
    });
  });
}

/** Listens on a socket, which keeps each connection open until the lock goes. */
function listening(at: string): Promise<MachineLock> {
  const guests = new Set<net.Socket>();
  const server = net.createServer((guest) => {
    guests.add(guest);
    guest.on('error', ignored);
    guest.on('close', () => guests.delete(guest));
    guest.resume();
  });
  const release = () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      guests.forEach((guest) => guest.destroy());
    });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(at, () => resolve({ release }));
  });
}

/** What ends the number of the days in the time that `ps` gives. */
const DAYS_END = '-';

/** How many of each part of a time make one of the part before it: seconds, minutes, then hours. */
const PARTS = [60, 60, 24] as const;

/** How many milliseconds a second has, and how much later than its socket a process can seem to start. */
const SECOND = 1000;
const START_SLACK = 2 * SECOND;

/** How long a process has run, in milliseconds, from the time as `ps` writes it: `[[days-]hours:]minutes:seconds`. */
function timeRun(written: string): number {
  const parts = written.trim().replace(DAYS_END, ':').split(':').map(Number).toReversed();
  let size = SECOND;
  let time = 0;
  for (const [at, part] of parts.entries()) {
    time += part * size;
    size *= PARTS[at] ?? 1;
  }
  return time;
}

/** When a process started, by the computer's clock, or none where the system does not say. */
const startOf = (pid: number): Promise<number | undefined> =>
  new Promise((resolve) => {
    execFile('/bin/ps', ['-o', 'etime=', '-p', String(pid)], (failed, written) => {
      const time = failed ? Number.NaN : timeRun(written);
      resolve(Number.isNaN(time) ? undefined : Date.now() - time);
    });
  });

/** Whether a process runs. One of another person counts, which the system lets no signal reach. */
function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (failed) {
    return codeOf(failed) !== 'ESRCH';
  }
}

/**
 * Whether the process that made a socket ended. Another process can have its number by now, which then
 * started after the socket was there. Where the system does not say when it started, it counts as the owner.
 */
async function hasEnded(pid: number, at: string): Promise<boolean> {
  if (!isRunning(pid)) {
    return true;
  }
  const started = await startOf(pid);
  const made = await fs.stat(at).catch(ignored);
  return started !== undefined && made !== undefined && started > made.mtimeMs + START_SLACK;
}

/**
 * Whether a refused connection proves that the owner is gone. On Linux it does. On macOS the system
 * also refuses where 128 connections wait for an owner that is stopped, so its process has to have ended.
 */
const isGone = async (pid: number, at: string): Promise<boolean> =>
  process.platform === 'linux' || (await hasEnded(pid, at));

/** What a person can do about each reason why the system makes no socket. */
const REMEDIES: Readonly<Record<string, string>> = {
  EACCES: 'This program is not allowed to write there. Give it the permission.',
  EPERM: 'This program is not allowed to write there. Give it the permission.',
  EROFS: 'That disk can only be read. Make the folder one that you can write to.',
  ENOSPC: 'That disk is full. Make room on it.',
  ENOENT: 'The folder is not there. Make it, and let each user write to it.',
  EMFILE: 'Too many files are open. Close some programs.',
  ENFILE: 'Too many files are open. Close some programs.',
  ENOTSUP: 'That disk holds no local sockets. Put the folder on a disk of this computer.',
};

/** The stop of a lock that has no socket, in plain words, with what the system gave as its cause. */
function noSocket(failed: unknown): never {
  const code = codeOf(failed);
  const why = REMEDIES[code] ?? `The system gave the code ${code}. Correct what it names.`;
  const place = process.platform === 'win32' ? 'as a named pipe' : `in ${SHARED_FOLDER}`;
  throw new Error(
    `scriv-tools could not make the lock that keeps two programs from one project, ${place}, so it did not write the project. ${why} Then try again.`,
    { cause: failed },
  );
}

/** Passes over a folder that is there already. */
function unlessThere(failed: unknown): void {
  if (codeOf(failed) !== 'EEXIST') {
    throw failed;
  }
}

/**
 * The person's own folder of sockets, which it makes where it is not there.
 *
 * @throws Error Where another person has the folder, or can write to it.
 */
async function socketFolder(): Promise<string> {
  const uid = process.getuid!();
  const folder = path.join(SHARED_FOLDER, `scriv-tools-${uid}`);
  await fs.mkdir(folder, { mode: OWNER_ONLY }).catch(unlessThere).catch(noSocket);
  const found = await fs.lstat(folder);
  if (!found.isDirectory() || found.uid !== uid || (found.mode & OTHERS) !== 0) {
    throw new Error(
      `${folder} has to be a folder that only you can use, since the lock of a project is in it. Another user made it or can write to it, so scriv-tools did not write the project. Remove it, or ask an administrator to, then try again.`,
    );
  }
  return folder;
}

/** The process that made a socket, as its name says: the lock's name, the process and random letters. */
function pidIn(file: string): number {
  const [, pid] = file.split('-');
  return Number(pid);
}

/** Looks at each other socket of a lock, and removes each whose owner is gone. Gives one that lives. */
async function liveRival(
  folder: string,
  name: string,
  own: string | undefined,
  until: number,
): Promise<Rival | undefined> {
  for (const file of await fs.readdir(folder)) {
    const at = path.join(folder, file);
    const pid = pidIn(file);
    // A dot starts the name of a socket that does not listen, so only its process can tell.
    if (file.startsWith(`.${name}-`) && (await hasEnded(pid, at))) {
      await fs.rm(at, { force: true });
    }
    if (!file.startsWith(`${name}-`) || file === own) {
      continue;
    }
    const found = await knock(at, until);
    if (found === 'refused' && (await isGone(pid, at))) {
      await fs.rm(at, { force: true });
    } else if (found !== 'gone') {
      return { pid, socket: typeof found === 'string' ? undefined : found };
    }
  }
  return undefined;
}

/** Puts a socket of this process in the folder. Its name is there only once it listens. */
async function claimed(folder: string, file: string): Promise<MachineLock> {
  const [hidden, shown] = [path.join(folder, `.${file}`), path.join(folder, file)];
  const socket = await listening(hidden).catch(noSocket);
  try {
    await fs.rename(hidden, shown);
  } catch (failed) {
    await socket.release();
    noSocket(failed);
  }
  return {
    release: async () => {
      // A file that stays has no owner, so the next one to look removes it.
      await fs.rm(shown, { force: true }).catch(ignored);
      await socket.release();
    },
  };
}

/** Claims the lock by a socket in the folder, or gives who else lives there. */
async function claimIn(
  folder: string,
  name: string,
  until: number,
): Promise<MachineLock | { rival: Rival; isTie: boolean }> {
  const first = await liveRival(folder, name, undefined, until);
  if (first !== undefined) {
    return { rival: first, isTie: false };
  }
  const file = `${name}-${process.pid}-${randomBytes(NAME_BYTES).toString('hex')}`;
  const own = await claimed(folder, file);
  try {
    const rival = await liveRival(folder, name, file, until);
    if (rival === undefined) {
      return own;
    }
    await own.release();
    return { rival, isTie: true };
  } catch (failed) {
    await own.release();
    throw failed;
  }
}

/** Claims the lock by the name of a pipe, or gives who else has it. */
async function claimPipe(
  name: string,
  until: number,
): Promise<MachineLock | { rival: Rival; isTie: boolean }> {
  const pipe = `\\\\.\\pipe\\scriv-tools-${name}`;
  try {
    return await listening(pipe);
  } catch (failed) {
    if (codeOf(failed) !== 'EADDRINUSE') {
      noSocket(failed);
    }
  }
  const found = await knock(pipe, until);
  return {
    rival: { pid: undefined, socket: typeof found === 'string' ? undefined : found },
    isTie: false,
  };
}

/**
 * Takes the lock of a name, once no other process of this person on this computer has it.
 *
 * @param name - The name, in letters and digits, 32 at most.
 * @param patience - How long to wait for it, in milliseconds. `Infinity` waits until it is free.
 * @returns The lock, or that it stayed busy.
 * @throws Error Where the folder of the sockets is not the person's own, or the system makes no socket.
 */
export async function takeMachineLock(
  name: string,
  patience: number,
): Promise<MachineLock | MachineLockBusy> {
  const until = Date.now() + patience;
  const folder = process.platform === 'win32' ? undefined : await socketFolder();
  for (let backoff = FIRST_BACKOFF; ; backoff = Math.min(backoff * 2, LAST_BACKOFF)) {
    const claim = await (folder === undefined
      ? claimPipe(name, until)
      : claimIn(folder, name, until));
    if ('release' in claim) {
      return claim;
    }
    const { rival, isTie } = claim;
    if (isTie) {
      // Each of the two stepped back, so the other one is no owner to wait for.
      rival.socket?.destroy();
    }
    if (isTie ? Date.now() >= until : !(await letsGo(rival, until))) {
      return { busy: { pid: rival.pid } };
    }
    await wait(Math.random() * backoff);
  }
}
