/**
 * The lock of a project between two processes, such as two commands, or a command and an app. One
 * holds it from its last look at the project's files through its last write. It covers the disk of
 * one computer, and the processes of one person.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import { notThere } from './file-reads.ts';
import { takeMachineLock } from './machine-lock.ts';
import type { MachineLock } from './machine-lock.ts';
import { ProjectBusyError } from './project-busy.ts';

/** How long a write waits for a project that another process writes, in milliseconds. */
export const PROJECT_PATIENCE = 10_000;

/** How many letters of a hash name a lock. */
const NAME_LETTERS = 24;

/** The locks that a piece of work holds, and those of the work around it. */
interface Holding {
  names: ReadonlySet<string>;
  /** Whether the work goes on. What it started and did not wait for can outlive it. */
  isHeld: boolean;
  around: Holding | undefined;
}

/** The locks that the work under way holds, so that a step of it never waits for itself. */
const holding = new AsyncLocalStorage<Holding>();

/** Whether the work under way, or work around it, holds a lock. */
const holds = (work: Holding | undefined, name: string): boolean =>
  work !== undefined && ((work.isHeld && work.names.has(name)) || holds(work.around, name));

/** Where a path really is, through each link and in the case that the disk has. It can be there or not. */
async function realPlace(at: string): Promise<string> {
  try {
    return await disk.realpath(at);
  } catch (failed) {
    const folder = path.dirname(at);
    if (!notThere(failed) || folder === at) {
      throw failed;
    }
    return path.join(await realPlace(folder), path.basename(at));
  }
}

/** The person who runs this process: a number, or a name on Windows. Not each number has a name. */
const person = () => process.getuid?.() ?? os.userInfo().username;

/** The name of a project's lock. Pipes are the whole computer's, so it has the person in it. */
const lockName = async (dir: string): Promise<string> =>
  createHash('sha256')
    .update(`${person()}\n${await realPlace(path.resolve(dir))}`)
    .digest('hex')
    .slice(0, NAME_LETTERS);

/**
 * Does work on projects of this computer's disk while no other process of this person writes them.
 * Work that runs inside such work on the same project goes on at once. Never wait for a person in it.
 *
 * @param dirs - Each project's `.scriv` folder, there or not: a move has its old and its new place.
 * @param work - The last look at the files, and the writes.
 * @param patience - How long to wait for another process, in milliseconds. Some seconds by default.
 *   `Infinity` waits until it lets go.
 * @returns What the work gives.
 * @throws {@link ProjectBusyError} When another process still writes one of them. The work did not start.
 */
export async function holdProjects<T>(
  dirs: readonly string[],
  work: () => Promise<T>,
  patience = PROJECT_PATIENCE,
): Promise<T> {
  const around = holding.getStore();
  const asked = new Map<string, string>();
  for (const dir of dirs) {
    asked.set(await lockName(dir), dir);
  }
  // Each process takes several locks in one order, so no two wait for each other.
  const missing = [...asked.keys()].filter((name) => !holds(around, name)).toSorted();
  const own: Holding = { names: new Set(missing), isHeld: true, around };
  const locks: MachineLock[] = [];
  try {
    for (const name of missing) {
      const taken = await takeMachineLock(name, patience);
      if ('busy' in taken) {
        throw new ProjectBusyError(asked.get(name)!, taken.busy.pid);
      }
      locks.push(taken);
    }
    return await holding.run(own, work);
  } finally {
    own.isHeld = false;
    for (const lock of locks) {
      await lock.release();
    }
  }
}
