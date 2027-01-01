import { ChildProcess, execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { FolderSyncError } from './folder-sync-error.ts';
import { machineDevice, readMachineDevice, syncFolder, writeFileWhole } from './local-files.ts';
import { isNameBeside } from './beside-project.ts';
import { WRITING } from './sitting-files.ts';
import { onPlatform } from '../../test/on-platform.ts';
import { DISK_FOLDER, emptyDisk, nodeFs } from '../../test/memory-node-fs.ts';

// The disk's own calls, on the disk in memory, so that one can be made to fail as a disk does.
vi.mock(import('node:fs'), async (original) => {
  const memory = await import('../../test/memory-node-fs.ts');
  const real = memory.nodeFs(await original());
  return {
    ...real,
    fsyncSync: vi.fn<typeof real.fsyncSync>(real.fsyncSync),
    openSync: vi.fn<typeof real.openSync>(real.openSync),
    renameSync: vi.fn<typeof real.renameSync>(real.renameSync),
    writeFileSync: vi.fn<typeof real.writeFileSync>(real.writeFileSync),
  };
});

vi.mock(import('node:os'), async (original) => {
  const real = await original();
  return { ...real, hostname: vi.fn<typeof real.hostname>(real.hostname) };
});

const text = (file: string) => fs.readFileSync(file, 'utf8');

/**
 * A folder holding one file, `a.rtf`, as it was before a write, on a disk in memory that is empty
 * but for it. What only the real disk proves of this module, its syncs, is the live check's
 * (`live/disk.live.ts`).
 */
function folder() {
  emptyDisk();
  const dir = path.join(DISK_FOLDER, 'local');
  fs.mkdirSync(dir);
  const file = path.join(dir, 'a.rtf');
  fs.writeFileSync(file, 'old');
  return { dir, file };
}

const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });

describe('writing a file whole', () => {
  it('puts the new bytes in its place, and leaves nothing else beside it', () => {
    const { dir, file } = folder();
    writeFileWhole(file, new TextEncoder().encode('new'));
    writeFileWhole(path.join(dir, 'b.md'), 'text');
    expect(text(file)).toBe('new');
    expect(text(path.join(dir, 'b.md'))).toBe('text');
    expect(fs.readdirSync(dir).toSorted()).toEqual(['a.rtf', 'b.md']);
  });

  it('leaves the old bytes, and no temporary file, when the disk fills partway through', () => {
    const { dir, file } = folder();
    vi.mocked(fs.writeFileSync).mockImplementationOnce((temporary) => {
      fs.writeFileSync(temporary, 'ne');
      throw full;
    });
    expect(() => writeFileWhole(file, new TextEncoder().encode('new'))).toThrow(full);
    expect(text(file)).toBe('old');
    expect(fs.readdirSync(dir)).toEqual(['a.rtf']);
  });

  it('leaves the old bytes, and no temporary file, when it cannot take the old one’s place', () => {
    const { dir, file } = folder();
    vi.mocked(fs.renameSync).mockImplementationOnce(() => {
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    });
    expect(() => writeFileWhole(file, 'new', path.join(dir, 'a.rtf.saving'))).toThrow('EPERM');
    expect(text(file)).toBe('old');
    expect(fs.readdirSync(dir)).toEqual(['a.rtf']);
  });

  it('syncs the new bytes to the disk before they take the file’s place, and its folder after', async () => {
    const real = nodeFs(await vi.importActual<typeof fs>('node:fs'));
    const { dir, file } = folder();
    const steps: string[] = [];
    const named = new Map<number, string>();
    const open = (...args: Parameters<typeof fs.openSync>) => {
      const held = real.openSync(...args);
      named.set(held, String(args[0]));
      return held;
    };
    const sync = (held: number) => {
      steps.push(`sync ${named.get(held)}`);
      real.fsyncSync(held);
    };
    vi.mocked(fs.openSync).mockImplementationOnce(open).mockImplementationOnce(open);
    vi.mocked(fs.fsyncSync).mockImplementationOnce(sync).mockImplementationOnce(sync);
    vi.mocked(fs.renameSync).mockImplementationOnce((from, to) => {
      steps.push(`rename ${String(from)} to ${String(to)}`);
      real.renameSync(from, to);
    });
    writeFileWhole(file, 'new');
    const temporary = steps[0]!.slice('sync '.length);
    expect(path.basename(temporary).startsWith('a.rtf.')).toBe(true);
    expect(temporary.endsWith(WRITING)).toBe(true);
    expect(steps).toEqual([`sync ${temporary}`, `rename ${temporary} to ${file}`, `sync ${dir}`]);
    expect(text(file)).toBe('new');
  });

  it('says the file is in place when its folder will not sync after', async () => {
    const real = nodeFs(await vi.importActual<typeof fs>('node:fs'));
    const { dir, file } = folder();
    const eio = Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' });
    vi.mocked(fs.fsyncSync)
      .mockImplementationOnce((held) => real.fsyncSync(held))
      .mockImplementationOnce(() => {
        throw eio;
      });
    let failed: unknown;
    try {
      writeFileWhole(file, 'new');
    } catch (thrown) {
      failed = thrown;
    }
    expect(failed).toBeInstanceOf(FolderSyncError);
    expect(failed).toMatchObject({
      message: `a.rtf is saved in ${dir}, but scriv-tools could not sync its folder to the disk: EIO: i/o error, fsync.`,
      cause: eio,
    });
    expect(text(file)).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['a.rtf']);
  });

  it("writes a project's file through a temporary file beside the .scriv, never inside it", () => {
    emptyDisk();
    const project = path.join(DISK_FOLDER, 'P.scriv');
    const file = path.join(project, 'Files', 'styles.xml');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const real = vi.mocked(fs.renameSync).getMockImplementation();
    const moved: string[] = [];
    vi.mocked(fs.renameSync).mockImplementationOnce((from, to) => {
      moved.push(String(from));
      real!(from, to);
    });
    writeFileWhole(file, 'new');
    expect(path.dirname(moved[0]!)).toBe(DISK_FOLDER);
    expect(isNameBeside(project, path.basename(moved[0]!), WRITING)).toBe(true);
    expect(text(file)).toBe('new');
    expect(fs.readdirSync(DISK_FOLDER)).toEqual(['P.scriv']);
  });
});

/** What Windows says when a folder is opened to sync it. */
const notOnWindows = Object.assign(new Error('EISDIR: illegal operation on a directory, open'), {
  code: 'EISDIR',
});

describe('syncing a folder', () => {
  it('syncs it to the disk, and says what stopped it, as the system gave it', async () => {
    const real = nodeFs(await vi.importActual<typeof fs>('node:fs'));
    const { dir } = folder();
    const synced: string[] = [];
    vi.mocked(fs.openSync).mockImplementationOnce((at, flags) => {
      synced.push(String(at));
      return real.openSync(at, flags);
    });
    await onPlatform('darwin', () => syncFolder(dir));
    expect(synced).toEqual([dir]);
    vi.mocked(fs.openSync).mockImplementationOnce(() => {
      throw notOnWindows;
    });
    await expect(onPlatform('linux', () => syncFolder(dir))).rejects.toThrow(notOnWindows);
  });

  it('does nothing on Windows, which won’t open a folder to sync it', async () => {
    const { dir } = folder();
    vi.mocked(fs.openSync).mockImplementationOnce(() => {
      throw notOnWindows;
    });
    await onPlatform('win32', () => syncFolder(dir));
    expect(fs.openSync).not.toHaveBeenCalled();
    vi.mocked(fs.openSync).mockReset();
  });

  it('lets a file written whole on Windows be saved, its folder left unsynced', async () => {
    const real = nodeFs(await vi.importActual<typeof fs>('node:fs'));
    const { dir, file } = folder();
    vi.mocked(fs.openSync).mockImplementation((at, flags) => {
      if (real.statSync(at, { throwIfNoEntry: false })?.isDirectory()) {
        throw notOnWindows;
      }
      return real.openSync(at, flags);
    });
    try {
      await onPlatform('win32', () => writeFileWhole(file, 'new'));
    } finally {
      vi.mocked(fs.openSync).mockReset();
    }
    expect(text(file)).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['a.rtf']);
  });
});

/** What scutil fails with for a name the Mac has none of. */
const unset = (name: string) =>
  Object.assign(new Error(`Command failed: /usr/sbin/scutil --get ${name}\n${name}: not set`), {
    code: 1,
  });

/** scutil as it answers each ask in turn, by what it writes or how it fails, never run itself. */
function scutilSays(...answers: (string | Error)[]) {
  for (const answer of answers) {
    vi.mocked(execFile).mockImplementationOnce((...args: unknown[]) => {
      const done = args.at(-1);
      const told = answer instanceof Error ? [answer, '', ''] : [null, answer, ''];
      if (typeof done === 'function') {
        Reflect.apply(done, undefined, told);
      }
      return new ChildProcess();
    });
  }
}

/** How scutil is asked for one of the Mac's names. */
const asked = (name: string) => [
  '/usr/sbin/scutil',
  ['--get', name],
  { encoding: 'utf8' },
  expect.any(Function),
];

const REFUSED =
  "scriv-tools could not read this Mac's local hostname, the name Scrivener gives the machine in a project it saves. Set one in System Settings ▸ General ▸ Sharing, under Local hostname, and try again.";

describe('the name of the machine a project is made on', () => {
  it("is a Mac's local hostname, the name Scrivener gives it in a project file", async () => {
    scutilSays('Adas-MacBook-Pro\n');
    expect(await readMachineDevice('darwin')).toBe('Adas-MacBook-Pro');
    expect(vi.mocked(execFile).mock.lastCall).toEqual(asked('LocalHostName'));
  });

  it('is the computer name on a Mac with no local hostname, which is still its own name', async () => {
    scutilSays(unset('LocalHostName'), 'Ada’s MacBook Pro\n');
    expect(await readMachineDevice('darwin')).toBe('Ada’s MacBook Pro');
    expect(vi.mocked(execFile).mock.lastCall).toEqual(asked('ComputerName'));
  });

  it('is refused in plain words on a Mac with neither name, never in scutil’s', async () => {
    scutilSays(unset('LocalHostName'), unset('ComputerName'));
    await expect(readMachineDevice('darwin')).rejects.toThrow(new Error(REFUSED));
  });

  it('is never read from a test, which says what scutil gives instead', async () => {
    const refused = await readMachineDevice('darwin').catch((failed: unknown) =>
      Reflect.get(Object(failed), 'cause'),
    );
    expect(refused).toEqual(
      new Error("A test tried to read this computer's own name: /usr/sbin/scutil"),
    );
  });

  it("is the host's name on another system", async () => {
    vi.mocked(os.hostname).mockReturnValueOnce('adas-laptop');
    expect(await readMachineDevice('linux')).toBe('adas-laptop');
  });

  it('is read once in a run, and again only after it could not be read', async () => {
    vi.mocked(execFile).mockClear();
    scutilSays(unset('LocalHostName'), unset('ComputerName'), 'Adas-MacBook-Pro\n');
    await onPlatform('darwin', async () => {
      await expect(machineDevice()).rejects.toThrow(new Error(REFUSED));
      expect(await machineDevice()).toBe('Adas-MacBook-Pro');
      expect(await machineDevice()).toBe('Adas-MacBook-Pro');
    });
    expect(execFile).toHaveBeenCalledTimes(3);
  });
});
