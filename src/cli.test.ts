import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { refused, streams, told } from '../test/cli-streams.ts';
import { withTargetFile } from '../test/compile-project.ts';
import { fixtureOnDisk } from '../test/fixture.ts';
import { PARA } from '../test/rtf-builder.ts';
import type { StructureItem } from './binder/structure.ts';
import { settingSkipped } from './compile/format-stops.ts';
import { DISK_FOLDER } from '../test/memory-node-fs.ts';
import type { Tool } from '@magicians/command-line/tool';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('./project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

let project: string;

beforeAll(async () => {
  run.command = (await import('./cli/main.ts')).tool;
  project = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'Hello' }] });
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** What a command wrote, and its exit code. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);
const stdout = async (...rawArgs: string[]) => (await ran(...rawArgs)).stdout;

/** The first line that the item command `command` tells for the command line `rest`. */
const firstLine = async (command: string, ...rest: string[]) =>
  (await told(run.command!, ['item', command, ...rest])).split('\n')[0];
const needs = async (...words: string[]) =>
  (await told(run.command!, ['snapshot', ...words])).split('\n')[0];

/** The warning of an image that the compile did not find, named in an item by its title. */
const missing = (image: string, item: string) =>
  `The compile found no image "${image}", named in "${item}". Add the image, or correct its name or path.`;

/** Lines, as a command writes them. */
const said = (lines: string[]) => lines.map((line) => `${line}\n`).join('');
const stderr = async (...rawArgs: string[]) => (await streams(run.command!, rawArgs)).stderr;

describe('new', () => {
  it('creates a project in a folder, which the rest of the commands can read', async () => {
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-new-'));
    const made = (await stdout('project', 'new', 'Fresh', '--folder', folder)).trim();
    expect(made).toBe(path.join(folder, 'Fresh.scriv'));
    expect(await stdout('format', 'list', made)).toContain('GitHub\t');
  });

  it('creates it here when told no folder', async () => {
    const folder = fs.realpathSync(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-here-')));
    vi.spyOn(process, 'cwd').mockReturnValue(folder);
    const made = (await stdout('project', 'new', 'Here')).trim();
    vi.restoreAllMocks();
    expect(made).toBe(path.join(folder, 'Here.scriv'));
  });
});

/** A path to export to, with no extension. */
const OUT = () => path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out');

/** A project to edit. */
const editing = () =>
  fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: `one${PARA}two`, custom: { place: 'sea' } },
      { id: 'B', title: 'B', text: 'other', custom: { place: 'sea' } },
      { id: 'F', title: 'F', type: 'Folder' },
    ],
    topLevel: [{ id: 'T', title: 'Trash', type: 'TrashFolder' }],
    scrivx: (scrivx) => {
      scrivx.customFields.push({ id: 'place', type: 'Text', title: 'Place' });
    },
  });

/** A project whose custom fields are Text fields with these IDs, and no others. */
const holding = (...ids: string[]) =>
  fixtureOnDisk({
    items: [{ id: 'A', title: 'A', text: 'one', custom: { place: 'sea' } }],
    scrivx: (scrivx) => {
      scrivx.customFields = ids.map((id) => ({ id, type: 'Text', title: id }));
    },
  });

describe('scriv-tools', () => {
  it('compiles to stdout, or to a file, and prints the path of the file', async () => {
    expect(await stdout('project', 'compile', project, '--author', 'Ada')).toContain(
      '::: {file=""}\n\nHello\n\n:::',
    );
    const output = path.join(project, '..', 'out.md');
    expect(
      await stdout('project', 'compile', project, '--format=Fixture Format', '-o', output),
    ).toBe(`${output}\n`);
    expect(fs.readFileSync(output, 'utf8')).toContain('Hello');
  });

  it("compiles through a format's post-processing, and warns on stderr that it skips it", async () => {
    const posted = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello' }],
      format: (format) => {
        format.postProcessing = { enabled: true, type: 'Script', script: 'pandoc' };
      },
    });
    const {
      stdout: text,
      stderr: warned,
      exit,
    } = await streams(run.command!, ['project', 'compile', posted]);
    expect(text).toContain('Hello');
    expect(warned).toContain(settingSkipped('processing/run', 'Fixture Format').message);
    expect(exit).toBe(EXIT.done);
  });

  it('gives each warning in the JSON as an object, with the setting that it is about', async () => {
    const posted = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: 'Hello' }],
      format: (format) => {
        format.postProcessing = { enabled: true, type: 'Script', script: 'pandoc' };
      },
    });
    const file = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out.md');
    const json = await streams(run.command!, ['project', 'compile', posted, '-o', file, '--json']);
    expect(JSON.parse(json.stdout).warnings).toEqual([
      {
        message: settingSkipped('processing/run', 'Fixture Format').message,
        setting: { id: 'processing/run', name: 'Post-process on command-line', pane: 'Processing' },
      },
    ]);
    expect(json.stderr).toBe('');
  });

  it('fills the author placeholders the metadata leaves empty from --author and its name options', async () => {
    const named = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: '<$author>: <$forename> <$surname>' }],
    });
    const names = ['--author', 'Ada Byron', '--author-first-name', 'Ada', '--author-last-name'];
    expect(await stdout('project', 'compile', named, ...names, 'Byron')).toContain(
      'Ada Byron: Ada Byron',
    );
    expect(await stdout('item', 'read', named, 'id:A', ...names, 'Byron')).toContain(
      'Ada Byron: Ada Byron',
    );
  });

  it('compiles to stdout with -o -, writing no file, and refuses - for --field or --check', async () => {
    expect(await stdout('project', 'compile', project, '--quiet-placeholders', '-o', '-')).toBe(
      await stdout('project', 'compile', project, '--quiet-placeholders'),
    );
    expect(fs.existsSync('-')).toBe(false);
    for (const option of [['--field', 'place'], ['--check']]) {
      expect(
        await told(run.command!, ['project', 'compile', project, '-o', '-', ...option]),
      ).toContain('--field and --check need --output with a path, not -.');
    }
  });

  it('writes a file for each value of a field, under a folder', async () => {
    const dir = editing();
    await stdout('item', 'set', dir, 'id:A', '--field', 'place', '--value', 'guide/sea.md');
    const folder = path.dirname(OUT());
    const compileEach = (...rest: string[]) =>
      stderr(
        'project',
        'compile',
        dir,
        '--quiet-placeholders',
        '--field',
        'place',
        '-o',
        folder,
        ...rest,
      );
    // The folder F has no text of its own, so its empty field leaves nothing out.
    expect(await compileEach()).toBe('');
    expect(fs.readFileSync(path.join(folder, 'guide', 'sea.md'), 'utf8')).toContain('one\ntwo');
    // A value with no .md is a folder, where each item has a file of its own.
    expect(fs.readFileSync(path.join(folder, 'sea', 'b.md'), 'utf8')).toContain('other');
    await stdout('item', 'set', dir, 'id:A', '--field', 'place', '--value', '');
    expect(await compileEach()).toBe(
      'The compile writes "A" to no file, because its Place field is empty. Give that field a path, or clear the document\'s Include in Compile box.\n',
    );
    expect(await told(run.command!, ['project', 'compile', dir, '--field', 'place'])).toContain(
      '--field and --check need --output.',
    );
    expect(await told(run.command!, ['project', 'compile', dir, '--check'])).toContain(
      'need --output',
    );
  });

  it('stops on a field the project does not have, naming the ones it has, writing nothing', async () => {
    const folder = path.dirname(OUT());
    for (const rest of [[], ['--check']]) {
      const args = [
        'project',
        'compile',
        holding('place', 'when'),
        '--field',
        'plaice',
        '-o',
        folder,
      ];
      expect(await told(run.command!, [...args, ...rest], EXIT.notFound)).toContain(
        'There is no custom field with the ID "plaice". The project has these field IDs: place, when.\n',
      );
    }
    expect(
      await told(
        run.command!,
        ['project', 'compile', holding(), '--field', 'place', '-o', folder],
        EXIT.notFound,
      ),
    ).toContain(
      'There is no custom field with the ID "place". The project has no custom fields.\n',
    );
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it('writes nothing when file names differ only by letter case, naming them', async () => {
    const dir = editing();
    await stdout('item', 'set', dir, 'id:B', '--field', 'place', '--value', 'Sea');
    const folder = path.dirname(OUT());
    expect(
      await refused(ran('project', 'compile', dir, '--field', 'place', '-o', folder)),
    ).toContain(
      'scriv-tools writes nothing while file names differ only by letter case or by the form of an accented letter, because a disk can take them for one file: "sea/a.md" (A) and "Sea/b.md" (B).',
    );
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it('lists what it leaves as written unless told to keep quiet', async () => {
    const tagged = fixtureOnDisk({
      items: [{ id: 'B', title: 'B', text: '<$nope> <$nope> x<!$Scr_Cs::0>' }],
      compile: ({ projectSettings }) => {
        projectSettings.metadata!.mmd[1]!.value = '<$alsoNope>';
      },
    });
    expect(await stderr('project', 'compile', tagged, '--author', 'Ada')).toBe(
      'The compile wrote <!$Scr_Cs::0> in "B" as it is.\n' +
        'The compile wrote <$alsoNope> as it is.\n' +
        'The compile wrote <$nope> in "B" as it is.\n',
    );
    expect(await stderr('project', 'compile', tagged, '--quiet-placeholders')).toBe('');
    expect(await stderr('item', 'read', tagged, 'id:B')).toBe(
      'The compile wrote <!$Scr_Cs::0> in "B" as it is.\n' +
        'The compile wrote <$nope> in "B" as it is.\n',
    );
    expect(await stderr('item', 'read', tagged, 'id:B', '--quiet-placeholders')).toBe('');
  });

  it('warns of each missing image, with --quiet-placeholders too, and in the JSON with --json', async () => {
    const both = '\\{$SCRImageLink[]=gone.png\\} <$img:far.png>';
    const dir = fixtureOnDisk({
      items: [
        { id: 'A', title: 'A', text: both },
        { id: 'B', title: 'B', text: both },
      ],
    });
    const ofB = [missing('gone.png', 'B'), missing('far.png', 'B')];
    const linked = [missing('gone.png', 'A'), missing('gone.png', 'B')];
    const all = [...linked, missing('far.png', 'A'), missing('far.png', 'B')];
    for (const quiet of [[], ['--quiet-placeholders']]) {
      expect(await ran('project', 'compile', dir, ...quiet)).toMatchObject({
        stdout: expect.stringContaining('MISSING_IMAGE:gone.png <$img:far.png>'),
        stderr: said(all),
        exit: EXIT.done,
      });
      expect(await ran('item', 'read', dir, 'id:B', ...quiet)).toEqual({
        stdout: 'MISSING_IMAGE:gone.png <$img:far.png>',
        stderr: said(ofB),
        exit: EXIT.done,
      });
    }
    const out = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out');
    expect(await stderr('item', 'export', dir, 'id:B', '-o', out)).toBe(said(all));
    const json = await ran('project', 'compile', dir, '-o', `${out}-all.md`, '--json');
    expect(JSON.parse(json.stdout)).toMatchObject({
      warnings: all.map((message) => ({ message })),
    });
    expect(json).toMatchObject({ stderr: '', exit: EXIT.done });
  });

  it('reads an item whose contents list pages, and warns of the images of that item alone', async () => {
    const dir = fixtureOnDisk({
      items: [
        { id: 'A', title: 'A', text: '<$toc>', custom: { targetfile: 'a.md' } },
        { id: 'B', title: 'B', text: '<$img:far.png>', custom: { targetfile: 'b.md' } },
      ],
      scrivx: withTargetFile,
    });
    expect(await ran('item', 'read', dir, 'id:A', '--contents', 'pages')).toMatchObject({
      stdout: expect.stringContaining('(b.md)'),
      stderr: '',
    });
  });

  it('warns of a front matter folder inside the Draft folder, compiling or exporting, and in the JSON with --json', async () => {
    const inDraft = fixtureOnDisk({
      items: [{ id: 'L', type: 'Folder', title: 'Licence', children: [{ id: 'T', text: 'MIT' }] }],
      compile: (settings) =>
        void (settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'L' },
        }),
    });
    const warning =
      'The front matter folder "Licence" is inside the Draft folder. Its items move to the front matter, and do not compile in their place in the Draft.\n';
    const { stdout: text, stderr: warned } = await streams(run.command!, [
      'project',
      'compile',
      inDraft,
    ]);
    expect(text).toContain('MIT');
    expect(warned).toBe(warning);
    const out = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out');
    expect(await stderr('item', 'export', inDraft, 'id:T', '--output', out)).toBe(warning);
    expect(fs.readFileSync(`${out}.md`, 'utf8')).toContain('MIT');
    const file = path.join(path.dirname(out), 'compiled.md');
    const json = await streams(run.command!, ['project', 'compile', inDraft, '-o', file, '--json']);
    expect(JSON.parse(json.stdout)).toMatchObject({
      written: [file],
      warnings: [{ message: warning.trim() }],
    });
    expect(json.stderr).toBe('');
  });

  it('names each value that a snapshot command needs and is not given, by its schema', async () => {
    expect(await needs('list')).toBe('scriv-tools snapshot list needs PROJECT and SELECTOR.');
    expect(await needs('list', project)).toBe('scriv-tools snapshot list needs SELECTOR.');
    expect(await needs('delete')).toBe(
      'scriv-tools snapshot delete needs PROJECT, SELECTOR, and SNAPSHOT.',
    );
    expect(await needs('delete', project)).toBe(
      'scriv-tools snapshot delete needs SELECTOR and SNAPSHOT.',
    );
  });

  it('names each value that an item command needs and is not given, by its schema', async () => {
    for (const command of ['show', 'trash', 'delete', 'set', 'find']) {
      expect(await firstLine(command)).toBe(
        `scriv-tools item ${command} needs PROJECT and SELECTOR.`,
      );
      expect(await firstLine(command, project)).toBe(`scriv-tools item ${command} needs SELECTOR.`);
    }
    expect(await firstLine('move')).toBe(
      'scriv-tools item move needs PROJECT, SELECTOR, and --to.',
    );
    expect(await firstLine('export', project)).toBe(
      'scriv-tools item export needs SELECTOR and -o, --output.',
    );
    expect(await firstLine('add')).toBe('scriv-tools item add needs PROJECT.');
    expect(await firstLine('import')).toBe(
      'scriv-tools item import needs PROJECT, SELECTOR, and FILE.',
    );
    expect(await firstLine('import', project, 'id:A')).toBe('scriv-tools item import needs FILE.');
    expect(await firstLine('ingest', project, 'id:A')).toBe('scriv-tools item ingest needs PATH.');
    expect(await firstLine('copy', project, 'id:A')).toBe('scriv-tools item copy needs TARGET.');
    expect(await firstLine('read', project)).toBe('scriv-tools item read needs SELECTOR.');
    expect(await firstLine('move', project, 'id:A')).toBe('scriv-tools item move needs --to.');
    expect(await firstLine('convert', project, 'id:A')).toBe(
      'scriv-tools item convert needs --to.',
    );
    expect(await firstLine('export', project, 'id:A')).toBe(
      'scriv-tools item export needs -o, --output.',
    );
  });

  it('reads one document', async () => {
    expect(await stdout('item', 'read', project, 'id:A')).toBe('Hello');
  });

  it('prints the binder as JSON', async () => {
    const structure: StructureItem[] = JSON.parse(await stdout('binder', 'show', project));
    const [draft] = structure;
    expect(draft?.children.map((item) => item.title)).toEqual(['A']);
  });

  it('lists the compile formats it finds', async () => {
    expect(await stdout('format', 'list', project)).toBe(
      `Fixture Format\t${path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat')}\n`,
    );
  });

  it('lists the compile formats as JSON with --json', async () => {
    expect(JSON.parse(await stdout('format', 'list', project, '--json'))).toEqual([
      {
        name: 'Fixture Format',
        file: path.join(project, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat'),
        sharesId: false,
      },
    ]);
  });

  it('finds the items a selector names, as JSON with --json', async () => {
    expect(JSON.parse(await stdout('item', 'find', project, 'id:A', '--json'))).toEqual([
      { id: 'A', path: 'Draft/A', title: 'A' },
    ]);
  });
});
