import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { takeMachineLock } from '../project/machine-lock.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// No test reads the name of the computer it runs on.
vi.mock(import('../project/local-files.ts'), async (real) => ({
  ...(await real()),
  machineDevice: async () => 'Adas-Mac',
}));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // A command loads its modules on its first run, which is slow, so the setup runs two.
  const dir = project();
  await ran('item', 'set', dir, 'id:A', '--title', 'Ay', '--dry-run');
  await ran('item', 'ingest', dir, 'path:Draft', pages(dir), '--dry-run');
});

beforeEach(() => {
  vi.mocked(takeMachineLock).mockReset();
});

const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** A project with two text items in its Draft folder. */
const project = () =>
  fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two' },
    ],
  });

/** Every file in a folder, with its bytes, so a test can see that nothing changed. */
const filesIn = (dir: string) =>
  Object.fromEntries(
    fs
      .readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((file) => fs.statSync(path.join(dir, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(dir, file), 'base64')]),
  );

/** The project file of a project. */
const scrivx = (dir: string) => path.join(dir, 'Fixture.scrivx');

/** Three versions of the project file beside `folder`, as the arguments of a merge. */
function versions(dir: string, folder: string): string[] {
  const text = fs.readFileSync(scrivx(dir), 'utf8');
  const names = ['.merge_file_a', '.merge_file_b', '.merge_file_c'];
  for (const name of names) {
    fs.writeFileSync(path.join(folder, name), text);
  }
  return names.map((name) => path.join(folder, name));
}

/** Writes a page for an ingest, in a folder beside the project, and gives the folder. */
function pages(dir: string): string {
  const folder = path.join(path.dirname(dir), 'pages');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'New.md'), 'A new page.\n');
  return folder;
}

describe('a command on a project that another process writes', () => {
  it.each<[string, (dir: string) => string[]]>([
    ['item set', (dir) => ['item', 'set', dir, 'id:A', '--title', 'Ay']],
    ['item ingest', (dir) => ['item', 'ingest', dir, 'path:Draft', pages(dir)]],
    ['snapshot take', (dir) => ['snapshot', 'take', dir, 'id:A', 'Before']],
    ['project mac-device', (dir) => ['project', 'mac-device', dir]],
    ['project new', (dir) => ['project', 'new', 'Fresh', '--folder', path.dirname(dir)]],
    ['version merge-scrivx', (dir) => ['version', 'merge-scrivx', ...versions(dir, dir)]],
  ])('stops %s, which writes nothing and says which project is busy', async (_name, args) => {
    const dir = project();
    const given = args(dir);
    const before = filesIn(path.dirname(dir));
    vi.mocked(takeMachineLock).mockResolvedValue({ busy: { pid: 9 } });
    const { exit, stderr, stdout } = await ran(...given);
    expect({ exit, stdout }).toEqual({ exit: EXIT.failed, stdout: '' });
    expect(stderr).toMatch(
      /Another program, process 9, writes \S+\.scriv now, so nothing was written\./,
    );
    expect(filesIn(path.dirname(dir))).toEqual(before);
  });

  it('stops where the other one saved while the command waited, and loses nothing of it', async () => {
    const dir = project();
    const theirs = fs
      .readFileSync(scrivx(dir), 'utf8')
      .replace('<Title>B</Title>', '<Title>Bee</Title>');
    vi.mocked(takeMachineLock).mockImplementationOnce(async () => {
      fs.writeFileSync(scrivx(dir), theirs);
      return { release: async () => {} };
    });
    const { exit, stderr } = await ran('item', 'set', dir, 'id:A', '--title', 'Ay');
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain(
      'The command stopped and wrote nothing, since this changed after the command read it: Fixture.scrivx. Run the command again.',
    );
    expect(fs.readFileSync(scrivx(dir), 'utf8')).toBe(theirs);
  });

  it('merges under git with no wait, since git hands the driver files outside the project', async () => {
    const dir = project();
    const { exit } = await ran(
      'version',
      'merge-scrivx',
      ...versions(dir, path.dirname(dir)),
      'Fixture.scriv/Fixture.scrivx',
    );
    expect(exit).toBe(EXIT.done);
    expect(takeMachineLock).not.toHaveBeenCalled();
  });

  it('is no matter to a dry run, which writes nothing', async () => {
    const dir = project();
    vi.mocked(takeMachineLock).mockResolvedValue({ busy: { pid: 9 } });
    const { exit } = await ran('item', 'ingest', dir, 'path:Draft', pages(dir), '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(takeMachineLock).not.toHaveBeenCalled();
  });

  it('takes the lock once for a save, though the save asks for it inside too', async () => {
    const dir = project();
    expect((await ran('item', 'ingest', dir, 'path:Draft', pages(dir))).exit).toBe(EXIT.done);
    expect(takeMachineLock).toHaveBeenCalledTimes(1);
  });
});
