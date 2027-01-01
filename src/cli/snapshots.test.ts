import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { refused, streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { OPEN_IN_SCRIVENER } from '../project/save.ts';
import { addSnapshot, SNAPSHOT_DATE_EXAMPLE } from '../project/snapshots.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import type { Tool } from '@magicians/command-line/tool';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

const ID = '9A858B28-B1DB-469C-833D-8ACA106361DA';
const TAKEN = '2026-11-11 18:59:27 -0500';
const LATER = '2026-11-12 09:30:00 -0500';
const SCRIVENER = heldFixture(`scrivener-snapshots/${ID}.snapshots`);

/** A project whose item has Scrivener's snapshot and a later one. */
async function snapshotted() {
  const dir = fixtureOnDisk({ items: [{ id: ID, title: 'Status', text: 'now' }] });
  const folder = path.join(dir, 'Snapshots', `${ID}.snapshots`);
  SCRIVENER.writeTo(folder);
  await addSnapshot(dir, ID, { title: 'Later', date: LATER }, '{\\rtf1 later}');
  return { dir, folder };
}

/** Every file under a folder, by its path inside it, with its bytes. */
const filesUnder = (folder: string) =>
  new Map(
    fs
      .readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const file = path.join(entry.parentPath, entry.name);
        return [path.relative(folder, file), fs.readFileSync(file)] as const;
      }),
  );

/** What a command wrote, and its exit code. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

describe('snapshots delete', () => {
  it('deletes the snapshot of that date, listing its files, and leaves the rest as they were', async () => {
    const { dir, folder } = await snapshotted();
    fs.writeFileSync(path.join(dir, 'Files', 'user.lock'), '');
    const item = path.join(dir, 'Files', 'Data', ID);
    const text = filesUnder(item);
    expect(
      await streams(run.command!, ['snapshot', 'delete', dir, `id:${ID}`, LATER, '--yes']),
    ).toEqual({
      stdout: `${path.join(folder, 'index.xml')}\nremoved ${path.join(folder, '2026-11-12-09-30-00-0500.rtf')}\n`,
      stderr: `${OPEN_IN_SCRIVENER}\n`,
      exit: EXIT.done,
    });
    expect(filesUnder(folder)).toEqual(filesUnder(SCRIVENER.dir));
    expect(filesUnder(item)).toEqual(text);
    const listed: unknown = JSON.parse(
      (await ran('snapshot', 'list', dir, `id:${ID}`, '--json')).stdout,
    );
    expect(listed).toMatchObject([{ date: TAKEN }]);
  });

  it('tells a date the item has no snapshot of as not found, writing nothing', async () => {
    const { dir } = await snapshotted();
    const before = filesUnder(dir);
    const missing = '2026-11-13 09:30:00 -0500';
    expect(await ran('snapshot', 'delete', dir, `id:${ID}`, missing, '--yes')).toEqual({
      stdout: '',
      stderr:
        `The item ${ID} has no snapshot dated "${missing}".\n\n` +
        '  SNAPSHOT  The date of the snapshot, as the list gives it. Put it last.\n\n' +
        'Run scriv-tools snapshot delete --help to see its arguments and options.\n',
      exit: EXIT.notFound,
    });
    expect(filesUnder(dir)).toEqual(before);
  });

  it.each(['read', 'delete'])(
    'snapshot %s refuses a date not in the form of the list, before it opens the project, and exits 2',
    async (command) => {
      expect(await ran('snapshot', command, 'Notes.scriv', `id:${ID}`, 'yesterday')).toEqual({
        stdout: '',
        stderr:
          `SNAPSHOT is wrong: it takes a date and time with its zone, such as ${SNAPSHOT_DATE_EXAMPLE}.\n\n` +
          '  SNAPSHOT  The date of the snapshot, as the list gives it. Put it last.\n\n' +
          `Run scriv-tools snapshot ${command} --help to see its arguments and options.\n`,
        exit: EXIT.usage,
      });
    },
  );

  it.each(['read', 'delete'])(
    'snapshot %s refuses a text form in its selector, takes the last word as SNAPSHOT, changes nothing, and exits 2',
    async (command) => {
      const { dir } = await snapshotted();
      const before = filesUnder(dir);
      const yes = command === 'delete' ? ['--yes'] : [];
      const words = ['snapshot', command, dir, `id:${ID}`, 'heading:x', LATER, ...yes];
      expect(await ran(...words)).toEqual({
        stdout: '',
        stderr:
          'This command acts on the whole item, so its selector takes one item form alone: id:<ID>, path:<binder path> or field:<field ID>=<value>.\n\n' +
          '  SELECTOR  The item, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. The command acts on the whole item, so it takes no heading:<text> or text:<text>.\n\n' +
          `Run scriv-tools snapshot ${command} --help to see its arguments and options.\n`,
        exit: EXIT.usage,
      });
      expect(filesUnder(dir)).toEqual(before);
    },
  );

  it('snapshot take needs its title, as its schema says, and exits 2', async () => {
    expect(await ran('snapshot', 'take', 'Notes.scriv')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools snapshot take needs SELECTOR and TITLE.\n\n' +
        '  SELECTOR  The item, as a selector: id:<ID>, path:<binder path> or field:<field ID>=<value>. The command acts on the whole item, so it takes no heading:<text> or text:<text>.\n' +
        '  TITLE  The title of the snapshot. Put it last.\n\n' +
        'Run scriv-tools snapshot take --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('with --dry-run, asks nothing, lists what it would delete, and deletes nothing', async () => {
    const { dir, folder } = await snapshotted();
    const before = filesUnder(dir);
    const { stdout } = await ran('snapshot', 'delete', dir, `id:${ID}`, LATER, '--dry-run');
    expect(stdout).toContain(path.join(folder, '2026-11-12-09-30-00-0500.rtf'));
    expect(filesUnder(dir)).toEqual(before);
  });

  it('asks first, and deletes nothing without a yes', async () => {
    const { dir } = await snapshotted();
    const before = filesUnder(dir);
    const stderr = await refused(ran('snapshot', 'delete', dir, `id:${ID}`, LATER));
    expect(stderr).toContain(
      'Nothing changed, because there is no terminal for the question. To go ahead, run the command again with --yes.',
    );
    expect(filesUnder(dir)).toEqual(before);
  });

  it('tells a refusal it does not make itself in one line', async () => {
    const { dir, folder } = await snapshotted();
    const index = path.join(folder, 'index.xml');
    fs.writeFileSync(
      index,
      fs.readFileSync(index, 'utf8').replace('<Title>Later', '<Odd/><Title>Later'),
    );
    expect(await refused(ran('snapshot', 'delete', dir, `id:${ID}`, LATER, '--yes'))).toContain(
      'Unsupported',
    );
  });
});
