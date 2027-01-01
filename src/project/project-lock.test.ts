import { userInfo } from 'node:os';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { disk } from '@magicians/filesystem/disk';
import { takeMachineLock } from './machine-lock.ts';
import { holdProjects as holdInBrowser } from './project-lock-browser.ts';
import { holdProjects, PROJECT_PATIENCE } from './project-lock.ts';
import { afterWriting, ProjectBusyError } from './project-busy.ts';
import { heldOnDisk, inLockedTurn } from './turns.ts';
import { memoryFiles } from './memory-files.ts';

vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>();
  return { ...os, userInfo: vi.fn<typeof os.userInfo>(os.userInfo) };
});

/** The locks that are taken now, each once, and each step in order. */
const held = new Set<string>();
const steps: string[] = [];

/** Where each path of the made-up disk really is. */
const REAL: Record<string, string> = {
  '/a/One.scriv': '/a/One.scriv',
  '/a/one.SCRIV': '/a/One.scriv',
  '/link.scriv': '/a/One.scriv',
  '/a/Two.scriv': '/a/Two.scriv',
  '/linked': '/a',
  '/': '/',
};

beforeEach(() => {
  held.clear();
  steps.length = 0;
  vi.spyOn(disk, 'realpath').mockImplementation(async (at: string) => {
    if (REAL[at] === undefined) {
      const code = at.startsWith('/shut') ? 'EACCES' : 'ENOENT';
      throw Object.assign(new Error(code), { code });
    }
    return REAL[at];
  });
  vi.mocked(takeMachineLock).mockReset();
  vi.mocked(takeMachineLock).mockImplementation(async (name) => {
    if (held.has(name)) {
      return { busy: { pid: 9 } };
    }
    held.add(name);
    steps.push(`take ${name}`);
    return {
      release: async () => {
        held.delete(name);
        steps.push(`release ${name}`);
      },
    };
  });
});

/** What an error says. */
const reasonOf = (failed: Error) => failed.message;

/** The names that a call asked for. */
const asked = () => vi.mocked(takeMachineLock).mock.calls.map(([name]) => name);

/** The name of the lock of a project. */
async function nameOf(dir: string): Promise<string> {
  await holdProjects([dir], async () => {});
  return asked().at(-1)!;
}

/** Steps that stop: at a busy project, and at a full disk. */
const busy = () => Promise.reject(new ProjectBusyError('/a/Two.scriv', 9));
const full = () => Promise.reject(new Error('full'));

describe('the lock of a project', () => {
  it('has one short name for each way to the project', async () => {
    const name = await nameOf('/a/One.scriv');
    expect(name).toMatch(/^[0-9a-f]{24}$/);
    expect(await nameOf('/a/one.SCRIV')).toBe(name);
    expect(await nameOf('/link.scriv')).toBe(name);
    expect(await nameOf('/a/Two.scriv')).not.toBe(name);
    // A project that is not there yet has its name by the folder that is.
    expect(await nameOf('/linked/New.scriv')).toBe(await nameOf('/a/New.scriv'));
  });

  it('knows the person by a number that has no name, or on Windows by the name', async () => {
    const named = vi.mocked(userInfo).mockImplementation(() => {
      throw new Error('ENOENT: no such user');
    });
    named.mockClear();
    vi.spyOn(process, 'getuid').mockReturnValue(1234);
    const name = await nameOf('/a/One.scriv');
    vi.spyOn(process, 'getuid').mockReturnValue(1235);
    expect(await nameOf('/a/One.scriv')).not.toBe(name);
    vi.stubGlobal('process', Object.create(process, { getuid: { value: undefined } }));
    named.mockReturnValue({ username: 'ada', uid: -1, gid: -1, shell: null, homedir: '/' });
    expect(await nameOf('/a/One.scriv')).toMatch(/^[0-9a-f]{24}$/);
    expect(named).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('tells what stops the look for the place', async () => {
    await expect(holdProjects(['/shut/One.scriv'], async () => {})).rejects.toThrow('EACCES');
  });

  it('is held for the work alone, also where the work fails', async () => {
    const work = holdProjects(['/a/One.scriv'], async () => {
      expect(held.size).toBe(1);
      throw new Error('stopped');
    });
    await expect(work).rejects.toThrow('stopped');
    expect(held.size).toBe(0);
    expect(takeMachineLock).toHaveBeenCalledWith(expect.any(String), PROJECT_PATIENCE);
  });

  it('is not asked for again by work inside', async () => {
    const got = await holdProjects(['/a/One.scriv'], () =>
      holdProjects(['/link.scriv', '/a/Two.scriv'], () =>
        holdProjects(['/a/One.scriv', '/a/Two.scriv'], async () => held.size),
      ),
    );
    expect(got).toBe(2);
    expect(asked()).toHaveLength(2);
  });

  it('is asked for by work that outlives the work around it', async () => {
    const gate = Promise.withResolvers<void>();
    let late: Promise<number> | undefined;
    await holdProjects(['/a/One.scriv'], async () => {
      late = gate.promise.then(() => holdProjects(['/a/One.scriv'], async () => held.size));
    });
    gate.resolve();
    expect(await late).toBe(1);
    expect(asked()).toHaveLength(2);
  });

  it('takes several in one order, and lets go of them where one is busy', async () => {
    await holdProjects(['/a/One.scriv', '/a/Two.scriv'], async () => {});
    await holdProjects(['/a/Two.scriv', '/a/One.scriv'], async () => {});
    const names = asked();
    expect(names.slice(0, 2)).toEqual(names.slice(2));
    held.add(names[1]!);
    const work = vi.fn<() => Promise<void>>();
    const stopped = await holdProjects(['/a/One.scriv', '/a/Two.scriv'], work, 5).catch(
      (failed: unknown) => failed,
    );
    expect(stopped).toBeInstanceOf(ProjectBusyError);
    expect(work).not.toHaveBeenCalled();
    expect([...held]).toEqual([names[1]]);
    expect(takeMachineLock).toHaveBeenLastCalledWith(names[1], 5);
  });

  it('says which project is busy, and the process that has it where the system tells', () => {
    expect(new ProjectBusyError('/a/One.scriv', 9).message).toBe(
      'Another program, process 9, writes /a/One.scriv now, so nothing was written. Wait until it is done, then try again.',
    );
    expect(new ProjectBusyError('/a/One.scriv').message).toMatch(/^Another program writes/);
  });

  it('says what the same work wrote before it met a busy project, and passes on any other stop', async () => {
    const stopped = await afterWriting(['One'], () => afterWriting(['Two'], busy)).catch(reasonOf);
    expect(stopped).toBe(
      'Another program, process 9, writes /a/Two.scriv now, so this did not change it. It wrote these before: One, Two. Wait until it is done, then try again.',
    );
    expect(await afterWriting([], busy).catch(reasonOf)).toContain('so nothing was written.');
    expect(await afterWriting(['One'], async () => 1)).toBe(1);
    expect(await afterWriting(['One'], full).catch(reasonOf)).toBe('full');
  });

  it('is of the disk alone, and a browser has none', async () => {
    expect(await heldOnDisk(['/a/One.scriv'], memoryFiles().promises, async () => 1)).toBe(1);
    expect(await inLockedTurn('/a/One.scriv', undefined, async () => 2)).toBe(2);
    expect(await holdInBrowser(['/a/One.scriv'], async () => 3)).toBe(3);
    expect(takeMachineLock).not.toHaveBeenCalled();
    expect(await heldOnDisk(['/a/One.scriv', undefined], disk, async () => held.size)).toBe(1);
  });
});
