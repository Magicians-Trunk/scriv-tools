import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import type { StructureItem } from '../binder/structure.ts';
import { streams, told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { findItem, indexBinder } from '../project/project.ts';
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

/**
 * A project with a chapter in the Draft, whose scene has a beat under it, and a folder of templates
 * and one of characters beside it, and a folder in the Trash.
 */
const project = () =>
  fixtureOnDisk({
    items: [
      {
        id: 'C',
        title: 'Chapter',
        type: 'Folder',
        children: [{ id: 'S', title: 'Scene', children: [{ id: 'B', title: 'Beat' }] }],
      },
    ],
    topLevel: [
      {
        id: 'TF',
        title: 'Templates',
        type: 'Folder',
        children: [{ id: 'SK', title: 'Sketch' }],
      },
      { id: 'CH', title: 'Characters', type: 'Folder' },
      { id: 'N', title: 'Note' },
      { id: 'U' },
      {
        id: 'TRASH',
        title: 'Trash',
        type: 'TrashFolder',
        children: [{ id: 'OLD', title: 'Old', type: 'Folder' }],
      },
    ],
  });

/** What a command wrote, and its exit code. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

const scrivx = (dir: string) => fs.readFileSync(path.join(dir, 'Fixture.scrivx'), 'utf8');
const item = async (dir: string, id: string) =>
  findItem(indexBinder((await heldProject(dir)).binder), id);

describe('set --templates-folder', () => {
  it("makes a folder the project's Templates folder, where Scrivener saves it, and clears it", async () => {
    const dir = project();
    await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
    expect((await heldProject(dir)).templateFolderId).toBe('TF');
    expect(scrivx(dir)).toMatch(
      /<\/RecentWritingHistory>\n {4}<TemplateFolderUUID>TF<\/TemplateFolderUUID>\n/,
    );
    await ran('item', 'set', dir, 'id:CH', '--templates-folder', 'no');
    expect((await heldProject(dir)).templateFolderId).toBe('TF');
    await ran('item', 'set', dir, 'id:CH', '--templates-folder', 'yes');
    expect((await heldProject(dir)).templateFolderId).toBe('CH');
    await ran('item', 'set', dir, 'id:CH', '--templates-folder', 'no');
    expect((await heldProject(dir)).templateFolderId).toBeUndefined();
    expect(scrivx(dir)).not.toContain('TemplateFolderUUID');
  });

  it('takes yes or no', async () => {
    expect(
      await told(run.command!, ['item', 'set', project(), 'id:TF', '--templates-folder', 'maybe']),
    ).toBe(
      '--templates-folder takes yes or no, not maybe.\n\n' +
        '  --templates-folder  Make the item the Templates folder of the project: yes or no. The Templates folder is a binder folder outside the Draft folder and the Trash.\n\n' +
        'Run scriv-tools item set --help to see its arguments and options.\n',
    );
  });
});

describe('set --default-template', () => {
  it("sets the template a folder's new subdocuments are made from, before its children, and clears it", async () => {
    const dir = project();
    await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
    await ran('item', 'set', dir, 'id:C', '--default-template', 'path:Templates/Sketch');
    await ran('item', 'set', dir, 'id:DRAFT', '--default-template', 'id:SK');
    expect((await item(dir, 'C')).defaultChildTemplateId).toBe('SK');
    expect((await item(dir, 'DRAFT')).defaultChildTemplateId).toBe('SK');
    expect(scrivx(dir)).toMatch(
      /<DefaultChildTemplateUUID>SK<\/DefaultChildTemplateUUID>\n\s*<Children>/,
    );
    await ran('item', 'set', dir, 'id:C', '--default-template', '');
    expect((await item(dir, 'C')).defaultChildTemplateId).toBeUndefined();
    expect((await item(dir, 'DRAFT')).defaultChildTemplateId).toBe('SK');
  });

  it('sets it on a text with items under it, which is a group as a folder is', async () => {
    const dir = project();
    await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
    expect((await ran('item', 'set', dir, 'id:S', '--default-template', 'id:SK')).exit).toBe(
      EXIT.done,
    );
    expect((await item(dir, 'S')).defaultChildTemplateId).toBe('SK');
    await ran('item', 'set', dir, 'id:S', '--default-template', '');
    expect((await item(dir, 'S')).defaultChildTemplateId).toBeUndefined();
  });
});

/** The project, its Templates folder set, and new texts in Characters made from Sketch. */
async function withDefault() {
  const dir = project();
  await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
  await ran('item', 'set', dir, 'id:SK', '--synopsis', 'Who they are');
  await ran('item', 'set', dir, 'id:CH', '--default-template', 'id:SK');
  return dir;
}

/** Runs `item add`, and gives the ID that it prints. */
async function added(dir: string, ...options: string[]) {
  const { stdout, exit } = await ran('item', 'add', dir, ...options);
  expect(exit).toBe(EXIT.done);
  return stdout.trim();
}

/** The synopsis of an item, or none where it has no file. */
function synopsis(dir: string, id: string) {
  const file = path.join(dir, 'Files', 'Data', id, 'synopsis.txt');
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

describe('item add in a folder with a default template', () => {
  it("makes a new text a copy of the template, with the template's title or the one given", async () => {
    const dir = await withDefault();
    const untitled = await added(dir, 'id:CH');
    const named = await added(dir, 'id:CH', '--title', 'Ann', '--index', '0');
    expect(await item(dir, untitled)).toMatchObject({ type: 'Text', title: 'Sketch' });
    expect(synopsis(dir, untitled)).toBe('Who they are');
    expect(synopsis(dir, named)).toBe('Who they are');
    expect((await item(dir, 'CH')).children).toMatchObject([
      { id: named, title: 'Ann' },
      { id: untitled, title: 'Sketch' },
    ]);
  });

  it('makes a plain text with --plain, and a folder with --folder', async () => {
    const dir = await withDefault();
    const plain = await added(dir, 'id:CH', '--plain', '--title', 'Ann');
    const folder = await added(dir, 'id:CH', '--folder', '--title', 'Crowd');
    expect(synopsis(dir, plain)).toBeUndefined();
    expect(await item(dir, folder)).toMatchObject({ type: 'Folder', title: 'Crowd' });
    expect(synopsis(dir, folder)).toBeUndefined();
  });

  it('makes a copy of the template that --template names, at the top of the binder too', async () => {
    const dir = await withDefault();
    const under = await added(dir, 'id:C', '--template', 'path:Templates/Sketch');
    const top = await added(dir, '--top', '--template', 'id:SK', '--title', 'Loose');
    expect(synopsis(dir, under)).toBe('Who they are');
    expect((await item(dir, 'C')).children.map(({ id }) => id)).toEqual(['S', under]);
    expect((await heldProject(dir)).binder[0]).toMatchObject({ id: top, title: 'Loose' });
    expect(synopsis(dir, top)).toBe('Who they are');
  });

  it('lists the files of the copy, and writes none with --dry-run', async () => {
    const dir = await withDefault();
    const before = scrivx(dir);
    const tried = await ran('item', 'add', dir, 'id:CH', '--dry-run');
    const copied = path.join(dir, 'Files', 'Data', tried.stdout.trim(), 'synopsis.txt');
    expect(tried.stderr).toContain(copied);
    expect(fs.existsSync(path.dirname(copied))).toBe(false);
    expect(scrivx(dir)).toBe(before);
    expect((await heldProject(dir)).binder.some(({ id }) => id === tried.stdout.trim())).toBe(
      false,
    );
  });

  it('refuses a template outside the Templates folder, and two kinds of new item', async () => {
    const dir = await withDefault();
    const before = scrivx(dir);
    const outside = await ran('item', 'add', dir, 'id:CH', '--template', 'id:N');
    expect(outside).toMatchObject({ exit: EXIT.usage });
    expect(outside.stderr).toContain('"Note" is not a template in "Templates".');
    const both = await ran('item', 'add', dir, 'id:CH', '--template', 'id:SK', '--folder');
    expect(both).toMatchObject({ exit: EXIT.usage });
    expect(both.stderr).toContain('Give only one of --folder, --plain and --template.');
    expect(scrivx(dir)).toBe(before);
  });
});

describe('structure', () => {
  it("shows the Templates folder and a folder's default template, and leaves them out where unset", async () => {
    const dir = project();
    const shown = async () => {
      const items: StructureItem[] = [];
      const walk = (list: StructureItem[]) => {
        for (const listed of list) {
          items.push(listed);
          walk(listed.children);
        }
      };
      const structure: StructureItem[] = JSON.parse((await ran('binder', 'show', dir)).stdout);
      walk(structure);
      return Object.fromEntries(
        items.map(({ id, templatesFolder, defaultTemplate }) => [
          id,
          { templatesFolder, defaultTemplate },
        ]),
      );
    };
    const unset = { templatesFolder: undefined, defaultTemplate: undefined };
    expect((await ran('binder', 'show', dir)).stdout).not.toMatch(
      /templatesFolder|defaultTemplate/,
    );
    await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
    await ran('item', 'set', dir, 'id:C', '--default-template', 'id:SK');
    const after = await shown();
    expect(after.TF).toEqual({ templatesFolder: true, defaultTemplate: undefined });
    expect(after.C).toEqual({ templatesFolder: undefined, defaultTemplate: 'SK' });
    for (const id of ['DRAFT', 'S', 'B', 'SK', 'CH', 'N', 'U']) {
      expect(after[id]).toEqual(unset);
    }
  });
});

/** The usage lines a refused `set` shows, by the argument it is about. */
const USAGE = {
  selector:
    /\n\n {2}SELECTOR {2}The item, as a selector: .*\n\nRun scriv-tools item set --help to see its arguments and options\.\n$/,
  template:
    /\n\n {2}--default-template {2}The template in the Templates folder .*\n\nRun scriv-tools item set --help to see its arguments and options\.\n$/,
};

/** What a refused `set` told, with `about`'s usage and exit code `exit`, having written nothing. */
async function refusedAs(about: RegExp, exit: ExitCode, dir: string, ...args: string[]) {
  const before = scrivx(dir);
  const { stdout, stderr, exit: ended } = await ran('item', 'set', dir, ...args);
  expect({ stdout, exit: ended, written: scrivx(dir) }).toEqual({
    stdout: '',
    exit,
    written: before,
  });
  expect(stderr).toMatch(about);
  return stderr.split('\n')[0];
}

/** What a `set` refused for its selector told, as a usage error. */
const refused = (dir: string, ...args: string[]) =>
  refusedAs(USAGE.selector, EXIT.usage, dir, ...args);

/** What a `set` refused for a selector that names nothing told, as not found. */
const notFound = (dir: string, ...args: string[]) =>
  refusedAs(USAGE.selector, EXIT.notFound, dir, ...args);

/** What a `set` refused for its --default-template told, as a usage error. */
const refusedTemplate = (dir: string, ...args: string[]) =>
  refusedAs(USAGE.template, EXIT.usage, dir, ...args);

describe('a bad target for a template setting', () => {
  it('is told as usage, writing nothing', async () => {
    const dir = project();
    expect(await refused(dir, 'id:N', '--templates-folder', 'yes')).toBe(
      'The Templates folder must be a folder, and "Note" is not one.',
    );
    expect(await refused(dir, 'id:C', '--templates-folder', 'yes')).toBe(
      'The Templates folder must be outside the Draft, and "Chapter" is in it.',
    );
    expect(await refused(dir, 'id:OLD', '--templates-folder', 'yes')).toBe(
      'The Templates folder must be outside the Trash, and "Old" is in it.',
    );
    expect(await refused(dir, 'id:U', '--templates-folder', 'yes')).toBe(
      'The Templates folder must be a folder, and "U" is not one.',
    );
    expect(await refused(dir, 'id:DRAFT', '--templates-folder', 'yes')).toBe(
      'The Templates folder is a folder added to the binder, not "Draft".',
    );
    expect(await notFound(dir, 'id:Z', '--templates-folder', 'yes')).toBe('Nothing matches id:Z');
    expect(await refusedTemplate(dir, 'id:CH', '--default-template', 'id:SK')).toBe(
      'The project has no Templates folder.',
    );
    await ran('item', 'set', dir, 'id:TF', '--templates-folder', 'yes');
    expect(await refused(dir, 'id:N', '--default-template', 'id:SK')).toBe(
      'A default template goes on a folder or a text with items under it, and "Note" is neither.',
    );
    expect(await refused(dir, 'id:B', '--default-template', 'id:SK')).toBe(
      'A default template goes on a folder or a text with items under it, and "Beat" is neither.',
    );
    expect(await refusedTemplate(dir, 'id:CH', '--default-template', 'id:S')).toBe(
      '"Scene" is not a template in "Templates".',
    );
    expect(await refusedTemplate(dir, 'id:CH', '--default-template', 'id:TF')).toBe(
      '"Templates" is not a template in "Templates".',
    );
  });
});
