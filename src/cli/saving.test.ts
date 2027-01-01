import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { disk } from '@magicians/filesystem/disk';
import { setItem } from '../binder/binder-edit.ts';
import { readModel } from '../project/model.ts';
import { openProject } from '../project/open-project.ts';
import { draftFolder, indexBinder } from '../project/project.ts';
import { inTurn } from '../project/turns.ts';
import type { Tool } from '@magicians/command-line/tool';
import { heldProject } from '../../test/held-fixture.ts';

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

const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** A project with two text items in its Draft folder, and a Trash. */
const project = () =>
  fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two' },
    ],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
  });

/** Every file in a folder, with its bytes, so a test can see that nothing changed. */
function filesIn(dir: string): Record<string, string> {
  const files = fs.readdirSync(dir, { recursive: true, encoding: 'utf8' });
  return Object.fromEntries(
    files
      .filter((file) => fs.statSync(path.join(dir, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(dir, file), 'base64')]),
  );
}

/** The last look before a save, which queues a read of the project file behind the save's turn. */
function lookingLast(dir: string) {
  const next: Promise<string>[] = [];
  const lastly = async () => {
    next.push(inTurn(dir, async () => fs.readFileSync(path.join(dir, 'Fixture.scrivx'), 'utf8')));
  };
  return { next, lastly };
}

/** The last look before a save, which stops it. */
const stopping = () => Promise.reject(new Error('This changed.'));

/** The edits of a form that has none. */
const NO_EDITS = { edits: [], problems: [], documents: new Map() };

const DRY = 'The command wrote nothing, because --dry-run was given.\n';

describe('the last look of a save', () => {
  it('is in the turn of the save, so no other save comes between', async () => {
    const dir = project();
    const model = await readModel(await openProject(dir, disk));
    setItem(model.project, indexBinder(model.project.binder).byId.get('A')!, { title: 'Ay' });
    const { next, lastly } = lookingLast(model.project.dir);
    const { saveEdits } = await import('./saving.ts');
    await saveEdits(model, NO_EDITS, { quiet: true }, {}, { lastly });
    expect(next).toHaveLength(1);
    expect(await next[0]).toContain('<Title>Ay</Title>');
  });

  it('stops the save, which then writes nothing', async () => {
    const dir = project();
    const before = filesIn(dir);
    const model = await readModel(await openProject(dir, disk));
    setItem(model.project, indexBinder(model.project.binder).byId.get('A')!, { title: 'Ay' });
    const { saveEdits } = await import('./saving.ts');
    await expect(saveEdits(model, NO_EDITS, {}, {}, { lastly: stopping })).rejects.toThrow(
      'This changed.',
    );
    expect(filesIn(dir)).toEqual(before);
  });
});

describe('a command that saves the project', () => {
  it('with --dry-run, prints the files it would write, and writes none', async () => {
    const dir = project();
    const before = filesIn(dir);
    const { stdout, stderr } = await ran('item', 'trash', dir, 'id:A', '--dry-run');
    expect(stdout).toContain(path.join(dir, 'Fixture.scrivx'));
    expect(stderr).toBe(DRY);
    expect(filesIn(dir)).toEqual(before);
  });

  it('with --dry-run, removes no file of a deleted item', async () => {
    const dir = project();
    await ran('item', 'trash', dir, 'id:A');
    const before = filesIn(dir);
    const { stdout } = await ran('item', 'delete', dir, 'id:A', '--yes', '--dry-run');
    expect(stdout).toContain(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'));
    expect(filesIn(dir)).toEqual(before);
  });

  it.each([
    { command: 'item delete', args: (dir: string) => ['item', 'delete', dir, 'id:A'] },
    { command: 'trash empty', args: (dir: string) => ['trash', 'empty', dir] },
    {
      command: 'format delete',
      args: (dir: string) => ['format', 'delete', dir, 'Draft'],
    },
    {
      command: 'item copy --replace',
      args: (dir: string) => ['item', 'copy', project(), 'id:B', dir, '--replace', 'id:B'],
    },
  ])('with --dry-run, $command asks nothing, and deletes nothing', async ({ args }) => {
    const dir = project();
    await ran('item', 'trash', dir, 'id:A');
    await ran('format', 'copy', dir, 'Fixture Format', 'Draft');
    const before = filesIn(dir);
    const { stdout, stderr, exit } = await ran(...args(dir), '--dry-run');
    expect(stderr).toContain(DRY);
    // `item copy` prints the new item's ID on stdout, and so its files on stderr.
    expect(`${stdout}${stderr}`).toContain(dir);
    expect(exit).toBe(EXIT.done);
    expect(filesIn(dir)).toEqual(before);
  });

  it('with --dry-run --json, prints the files it would write as JSON, and writes none', async () => {
    const dir = project();
    const before = filesIn(dir);
    const { stdout, stderr } = await ran(
      'item',
      'set',
      dir,
      'id:A',
      '--title',
      'Ay',
      '--dry-run',
      '--json',
    );
    expect(JSON.parse(stdout)).toEqual({
      dryRun: true,
      written: [path.join(dir, 'Fixture.scrivx')],
      removed: [],
      warnings: [],
    });
    expect(stderr).toBe('');
    expect(filesIn(dir)).toEqual(before);
  });

  it('with --json, prints the ID of what it made with the files it wrote', async () => {
    const dir = project();
    const { stdout, stderr } = await ran(
      'item',
      'add',
      dir,
      'path:Draft',
      '--title',
      'C',
      '--json',
    );
    const result = JSON.parse(stdout);
    expect(result).toMatchObject({ dryRun: false, removed: [], warnings: [] });
    expect(result.written).toContain(path.join(dir, 'Fixture.scrivx'));
    expect(stderr).toBe('');
    const added = draftFolder(await heldProject(dir)).children.at(-1)!;
    expect({ id: result.id, title: added.title }).toEqual({ id: added.id, title: 'C' });
  });

  it('with --quiet, prints no files: only the ID of what it made', async () => {
    const dir = project();
    const { stdout, stderr } = await ran('item', 'add', dir, 'path:Draft', '--title', 'C', '-q');
    expect(stdout).toBe(`${draftFolder(await heldProject(dir)).children.at(-1)!.id}\n`);
    expect(stderr).toBe('');
    expect(await ran('item', 'set', dir, 'id:A', '--title', 'Ay', '--quiet')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(draftFolder(await heldProject(dir)).children[0]!.title).toBe('Ay');
  });
});
