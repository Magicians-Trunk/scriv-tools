/** The ending that a person types on the name of what a command makes. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// A new project holds the name of the computer, which no test asks the system for.
vi.mock(import('../project/local-files.ts'), async (real) => ({
  ...(await real()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await Promise.all([import('./binder.ts'), import('./templates.ts'), import('./formats.ts')]);
});

const cli = (...args: string[]) => streams(run.command!, args);

/** A project with one item. */
const project = () => fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });

/** The forms that a person gives the folder of a project in. */
const FOLDERS = ['Notes.scriv', 'Notes.SCRIV', 'Notes.scriv/', 'Notes.SCRIV/'];

/** Each command that makes a project, by the path that a person types. */
const MAKERS: [string, (at: string) => string[]][] = [
  [
    'project new',
    (at) => [
      'project',
      'new',
      path.basename(at) + (at.endsWith('/') ? '/' : ''),
      '--folder',
      path.dirname(at),
    ],
  ],
  ['item copy --new', (at) => ['item', 'copy', project(), 'id:A', at, '--new']],
  ['project scrub', (at) => ['project', 'scrub', project(), at]],
];

describe.each(MAKERS)('%s', (_name, command) => {
  it.each(FOLDERS)('makes Notes.scriv from %s', async (typed) => {
    const folder = scratchFolder('made');
    expect(await cli(...command(`${folder}/${typed}`))).toMatchObject({ exit: EXIT.done });
    expect(fs.readdirSync(folder)).toEqual(['Notes.scriv']);
    expect(fs.readdirSync(path.join(folder, 'Notes.scriv')).join()).toContain('.scrivx');
  });

  it.each(FOLDERS)('leaves a folder that is there as it is, for %s', async (typed) => {
    const folder = scratchFolder('there');
    const there = path.join(folder, 'Notes.scriv');
    fs.mkdirSync(there);
    fs.writeFileSync(path.join(there, 'mine.txt'), 'mine');
    const { stderr, exit } = await cli(...command(`${folder}/${typed}`));
    expect(stderr).toContain(`${there} is already there.`);
    expect(exit).toBe(EXIT.alreadyThere);
    expect(fs.readdirSync(folder)).toEqual(['Notes.scriv']);
    expect(fs.readdirSync(there)).toEqual(['mine.txt']);
  });
});

describe('project new', () => {
  it('takes a name with no ending, also with a slash after it', async () => {
    const folder = scratchFolder('bare');
    expect((await cli('project', 'new', 'Notes/', '--folder', folder)).exit).toBe(EXIT.done);
    expect(fs.readdirSync(folder)).toEqual(['Notes.scriv']);
  });

  it('refuses the ending alone', async () => {
    const { exit } = await cli('project', 'new', '.scriv', '--folder', scratchFolder('alone'));
    expect(exit).toBe(EXIT.failed);
  });

  it('makes one from a template by a name with the ending', async () => {
    const folder = scratchFolder('templated');
    const template = path.join(folder, 'T.scrivtemplate');
    await cli(...saved(project(), template));
    const command = ['project', 'new', 'Notes.SCRIV', '--folder', folder, '--template', template];
    expect((await cli(...command, '--dry-run')).exit).toBe(EXIT.done);
    expect((await cli(...command)).exit).toBe(EXIT.done);
    expect(fs.readdirSync(folder).toSorted()).toEqual(['Notes.scriv', 'T.scrivtemplate']);
  });
});

/** The command that saves a project as a template. */
const saved = (dir: string, output: string) => [
  'template',
  'save',
  dir,
  '-o',
  output,
  '--title',
  'T',
  '--category',
  'Fiction',
  '--icon',
  'Novel',
];

describe('a file with an ending of its own', () => {
  it.each(['T.scrivtemplate', 'T.SCRIVTEMPLATE', 'T.scrivtemplate/'])(
    'is T.scrivtemplate for template save -o %s',
    async (typed) => {
      const folder = scratchFolder('template');
      expect((await cli(...saved(project(), `${folder}/${typed}`))).exit).toBe(EXIT.done);
      expect(fs.readdirSync(folder)).toEqual(['T.scrivtemplate']);
    },
  );

  it.each(['F.scrformat', 'F.SCRFORMAT', 'F.scrformat/'])(
    'is F.scrformat for format export -o %s',
    async (typed) => {
      const folder = scratchFolder('format');
      const { dir } = await withFormat();
      expect((await cli('format', 'export', dir, 'Site', '-o', `${folder}/${typed}`)).exit).toBe(
        EXIT.done,
      );
      expect(fs.readdirSync(folder)).toEqual(['F.scrformat']);
    },
  );

  it('stays as typed for a path with no ending', async () => {
    const folder = scratchFolder('no-ending');
    const { dir } = await withFormat();
    expect((await cli('format', 'export', dir, 'Site', '-o', `${folder}/F`)).exit).toBe(EXIT.done);
    expect(fs.readdirSync(folder)).toEqual(['F']);
  });

  it.each(['page', 'page.md', 'page.MD', 'page.json'])(
    'is page.md and page.json for item export -o %s',
    async (typed) => {
      const folder = scratchFolder('export');
      expect(
        (await cli('item', 'export', project(), 'id:A', '-o', `${folder}/${typed}`)).exit,
      ).toBe(EXIT.done);
      expect(fs.readdirSync(folder).toSorted()).toEqual(['page.json', 'page.md']);
    },
  );
});

/** A project with a format named Site, and the files of its formats. */
async function withFormat(name = 'Site') {
  const dir = project();
  expect((await cli('format', 'new', dir, name)).exit).toBe(EXIT.done);
  const formats = () => fs.readdirSync(path.join(dir, 'Settings', 'Compile Formats'));
  return { dir, formats };
}

describe('the name of a compile format', () => {
  it.each(['Site.scrformat', 'Site.SCRFORMAT'])(
    'keeps one ending in format new %s',
    async (name) => {
      expect((await withFormat(name)).formats()).toContain('Site.scrformat');
    },
  );

  it.each([
    ['format copy', (dir: string) => ['format', 'copy', dir, 'Site', 'Blog.scrformat']],
    ['format set', (dir: string) => ['format', 'set', dir, 'Site', '--name', 'Blog.scrformat']],
  ])('keeps one ending in %s', async (_name, command) => {
    const { dir, formats } = await withFormat();
    expect((await cli(...command(dir))).exit).toBe(EXIT.done);
    expect((await cli('format', 'show', dir, 'Blog')).exit).toBe(EXIT.done);
    expect(formats().filter((file) => /scrformat\.scrformat$/i.test(file))).toEqual([]);
  });

  it('keeps one ending in format import', async () => {
    const { dir, formats } = await withFormat();
    const file = path.join(scratchFolder('import'), 'F.scrformat');
    await cli('format', 'export', dir, 'Site', '-o', file);
    const { exit } = await cli('format', 'import', dir, file, '--name', 'Blog.scrformat');
    expect(exit).toBe(EXIT.done);
    expect(formats()).toContain('Blog.scrformat');
  });
});
