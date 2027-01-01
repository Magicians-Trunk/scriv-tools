import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { defineCommand, resolve } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { streams, told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { DISK_FOLDER, filesOnDisk } from '../../test/memory-node-fs.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { PROJECT_FORMATS, readFormatFile } from '../compile/compile-format.ts';
import { writeScrformat } from '../compile/scrformat.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { LeftoverWritesError, WRITING } from '../project/sitting-files.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { GroupedTool } from '@magicians/command-line/tool';

const run = vi.hoisted(() => ({
  command: undefined as GroupedTool | undefined,
}));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

// The command line loads a command's module, and its own errors, only when it reaches them. The help
// of the tool loads every command's. They load here, once, so that no test waits for that load.
beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  await streams(run.command, ['--help']);
  await resolve(run.command.errors);
});

/** A fixture project on the disk in memory, which the commands open and save there. Returns its folder. */
const held = (options: FixtureOptions): string => fixtureOnDisk(options);

/** A project in memory with one item. */
const project = () => held({ items: [{ id: 'A', title: 'A', text: 'one' }] });

/**
 * An empty folder of the test's own on the disk in memory, for a test of what the disk itself
 * refuses, such as a path that is no project, or a folder under a file.
 */
const folder = () => fs.mkdtempSync(path.join(DISK_FOLDER, 'told-'));

/**
 * What a command that cannot do as asked told, with the exit code `exit`: the one line, before
 * where its help is.
 */
async function line(exit: ExitCode, command: string, ...rest: string[]): Promise<string> {
  const stderr = await told(run.command!, [...command.split(' '), ...rest], exit);
  const end = `\n\nRun scriv-tools ${command} --help to see its arguments and options.\n`;
  expect(stderr.endsWith(end)).toBe(true);
  const said = stderr.slice(0, -end.length);
  expect(said).not.toContain('\n');
  return said;
}

describe('a command that cannot do as asked', () => {
  it('says so in one line with where its help is, and exits 3 or 1, for a project that is not one', async () => {
    const dir = folder();
    const missing = path.join(dir, 'nonexistent');
    expect(await line(EXIT.notFound, 'binder show', missing)).toBe(`Project not found: ${missing}`);
    expect(await line(EXIT.failed, 'binder show', dir)).toBe(
      `${dir} is not a Scrivener project, since it holds no .scrivx file. Give the .scriv folder of a project.`,
    );
    const notes = path.join(dir, 'notes.txt');
    fs.writeFileSync(notes, 'hi\n');
    expect(await line(EXIT.failed, 'binder show', notes)).toMatch(
      /notes\.txt is not well-formed XML, so the file may be incomplete or damaged\. At line 1: .+\.$/u,
    );
  });

  it('for a project file cut off, or with no binder', async () => {
    const dir = project();
    const file = path.join(dir, 'Fixture.scrivx');
    const whole = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, whole.slice(0, whole.indexOf('</Binder>') + 12));
    expect(await line(EXIT.failed, 'binder show', dir)).toContain(`${file} is not well-formed XML`);
    fs.writeFileSync(file, '<ScrivenerProject/>');
    expect(await line(EXIT.failed, 'binder show', dir)).toBe(`${file} has no binder.`);
  });

  it('for a compile format the project lacks, as not found', async () => {
    expect(await line(EXIT.notFound, 'project compile', project(), '--format', 'nosuch')).toMatch(
      /^Compile format not found: nosuch\. Found: Fixture Format/u,
    );
  });

  it('for a folder that is not there, or is a file', async () => {
    const dir = folder();
    const missing = path.join(dir, 'nonexistent');
    expect(await line(EXIT.notFound, 'template list', missing)).toBe(
      `There is no file or folder at ${missing}.`,
    );
    const notes = path.join(dir, 'notes.txt');
    fs.writeFileSync(notes, 'hi\n');
    expect(await line(EXIT.failed, 'template list', notes)).toBe(`${notes} is not a folder.`);
    // The disk refuses a folder under a file as not a folder, or as there already: exit 1 or 5.
    const { stderr, exit } = await streams(run.command!, [
      'project',
      'new',
      'X',
      '--folder',
      path.join(notes, 'dir'),
    ]);
    expect(stderr).toMatch(
      /^(?:.*notes\.txt.* is not a folder|There is already a file or folder at .*notes\.txt.*)\.\n/u,
    );
    expect(exit).toBe(stderr.startsWith('There is already') ? EXIT.alreadyThere : EXIT.failed);
  });

  it('for a new project that is already there, or that no project can be called', async () => {
    const dir = folder();
    const { stdout } = await streams(run.command!, ['project', 'new', 'Same', '--folder', dir]);
    const made = path.join(dir, 'Same.scriv');
    expect(stdout).toBe(`${made}\n`);
    expect(await line(EXIT.alreadyThere, 'project new', 'Same', '--folder', dir)).toBe(
      `${made} is already there.`,
    );
    expect(await line(EXIT.alreadyThere, 'project scrub', made, made)).toBe(
      `${made} is already there.`,
    );
    expect(await line(EXIT.failed, 'project new', 'a/b', '--folder', dir)).toBe(
      'A project cannot have the name "a/b".',
    );
  });

  it('for a delete into a project that a cut-short write left files in, asking nothing first', async () => {
    const dir = held({
      items: [{ id: 'A', title: 'A', text: 'one' }],
      topLevel: [
        { id: 'TRASH', title: 'Trash', type: 'TrashFolder', children: [{ id: 'G', title: 'G' }] },
      ],
    });
    const formats = path.join(dir, ...PROJECT_FORMATS);
    const { model } = await readFormatFile(path.join(formats, 'Fixture-Format.scrformat'));
    model.name = 'Other Format';
    model.id = 'OTHER';
    fs.writeFileSync(path.join(formats, 'Other-Format.scrformat'), writeScrformat(model));
    const left = `${dir}.0f1e${WRITING}`;
    fs.writeFileSync(left, 'part');
    const before = filesOnDisk();
    const { message } = new LeftoverWritesError([left]);
    for (const command of [
      ['item', 'delete', dir, 'id:G'],
      ['trash', 'empty', dir],
      ['format', 'delete', dir, 'Fixture Format'],
    ]) {
      const [first] = (await told(run.command!, command, EXIT.failed)).split('\n\n');
      expect(first).toBe(message);
      expect(filesOnDisk()).toEqual(before);
    }
  });

  it('for a save that finds files a cut-short write left, which --remove-leftovers removes', async () => {
    const dir = held({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const left = `${dir}.0f1e${WRITING}`;
    fs.writeFileSync(left, 'part');
    const before = filesOnDisk();
    const command = ['item', 'set', dir, 'id:A', '--title', 'B'];
    const stderr = await told(run.command!, command, EXIT.failed);
    expect(filesOnDisk()).toEqual(before);
    expect(stderr).toBe(
      `A write cut short left a file beside the project, so the save stopped and changed nothing: ${left}. To remove it and save, save again with the remove-leftovers option.\n\n` +
        '  --remove-leftovers  Remove each file that a write cut short left beside the project, then save. Without this option, the command stops on such a file, and changes nothing.\n\n' +
        'Run scriv-tools item set --help to see its arguments and options.\n',
    );
    const { stdout } = await streams(run.command!, [...command, '--remove-leftovers']);
    expect(stdout).toBe(`${path.join(dir, 'Fixture.scrivx')}\nremoved ${left}\n`);
    expect(fs.existsSync(left)).toBe(false);
  });

  it('for a place the binder lacks', async () => {
    const dir = project();
    expect(
      await line(EXIT.failed, 'item add', dir, 'path:Draft', '--title', 'T', '--index', '999'),
    ).toBe('"Draft" has no place 999 among its items.');
  });

  it('for a snapshot of an item with no text, taking none', async () => {
    const dir = held({
      items: [
        { id: 'A', title: 'A', text: 'one' },
        { id: 'E', title: 'E' },
      ],
    });
    expect(await line(EXIT.failed, 'snapshot take', dir, 'id:E', 'Before')).toBe(
      "The item E has no text. A snapshot keeps only an item's text.",
    );
    expect(fs.existsSync(path.join(dir, 'Snapshots', 'E.snapshots'))).toBe(false);
  });

  it('for a JSON file an option names that is not JSON', async () => {
    const dir = project();
    const file = path.join(folder(), 'bad.json');
    fs.writeFileSync(file, '{');
    const usage = (command: string, option: string) =>
      new RegExp(
        `^${file} does not hold valid JSON\\. --${option} takes a JSON file\\.\n\n {2}--${option} {2}.+\n\nRun scriv-tools ${command} --help to see its arguments and options\\.\n$`,
        'u',
      );
    expect(await told(run.command!, ['project', 'choices', dir, '--set', file])).toMatch(
      usage('project choices', 'set'),
    );
    expect(
      await told(run.command!, [
        'project',
        'scrub',
        dir,
        path.join(folder(), 'Copy.scriv'),
        '--words',
        file,
      ]),
    ).toMatch(usage('project scrub', 'words'));
    expect(
      await told(run.command!, [
        'item',
        'export',
        dir,
        'id:A',
        '-o',
        `${file}-out`,
        '--mapping',
        file,
      ]),
    ).toMatch(usage('item export', 'mapping'));
    expect(await told(run.command!, ['format', 'set', dir, '--design', file])).toMatch(
      usage('format set', 'design'),
    );
    const edited = path.join(folder(), 'edited.json');
    fs.writeFileSync(edited, '[');
    expect(await line(EXIT.failed, 'item import', dir, 'id:A', edited)).toBe(
      `${edited} is not JSON.`,
    );
  });

  it('keeps the stack trace of what is no mistake of the person’s, and says that it is a bug', async () => {
    const dir = project();
    const bug = new TypeError('not a function');
    const stringify = vi.spyOn(JSON, 'stringify').mockImplementation(() => {
      throw bug;
    });
    try {
      const stderr = await told(run.command!, ['binder', 'show', dir], EXIT.failed);
      expect(stderr.startsWith(`${bug.stack}\n\nThis is a bug in scriv-tools.`)).toBe(true);
    } finally {
      stringify.mockRestore();
    }
  });
});

/** What scriv-tools tells of `error` when a command stops on it, with exit code 1. */
async function lineOf(error: Error): Promise<string> {
  const stop = defineCommand({
    run() {
      throw error;
    },
  });
  const tool: GroupedTool = { ...run.command!, groups: [{ title: 'Stop', commands: { stop } }] };
  const stderr = await told(tool, ['stop'], EXIT.failed);
  const end = '\n\nRun scriv-tools stop --help to see its arguments and options.\n';
  expect(stderr.endsWith(end)).toBe(true);
  return stderr.slice(0, -end.length);
}

describe('the line an error is told in', () => {
  it('is its message, with exit code 1, for what the library or the command line refuses', async () => {
    expect(await lineOf(new EditError('No.'))).toBe('No.');
    expect(await lineOf(new UnsupportedError('this', 'Do that'))).toBe(
      'Unsupported: this. Do that',
    );
    expect(await lineOf(new Error('Project not found: x'))).toBe('Project not found: x');
  });
});
