import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { streams, told } from '../../test/cli-streams.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { tool } from './main.ts';
import type { StructureItem } from '../binder/structure.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const BASIC = heldFixture('basic.scriv');
const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'project-choices-'));

let made = 0;
/** A copy of the basic fixture, and a JSON file beside it that holds `given`. */
function withFile(given: object): { project: string; file: string } {
  made += 1;
  const project = BASIC.writeTo(path.join(folder, `${made}.scriv`));
  const file = path.join(folder, `${made}.json`);
  fs.writeFileSync(file, JSON.stringify(given));
  return { project, file };
}

/** The compile panel's choices, as `project choices` prints them. */
async function choices(project: string) {
  const { stdout, exit } = await streams(tool, ['project', 'choices', project]);
  expect(exit).toBe(EXIT.done);
  return JSON.parse(stdout);
}

/** Runs `project choices --set` with `file`, and expects it to save. */
async function set(project: string, file: string) {
  const { exit } = await streams(tool, ['project', 'choices', project, '--set', file, '--quiet']);
  expect(exit).toBe(EXIT.done);
}

/** Adds folders beside the Draft, and gives the ID of each. */
async function folders(project: string, ...titles: string[]): Promise<string[]> {
  const ids: string[] = [];
  for (const title of titles) {
    const added = await streams(tool, [
      'item',
      'add',
      project,
      '--top',
      '--folder',
      '--title',
      title,
    ]);
    expect(added.exit).toBe(EXIT.done);
    ids.push(added.stdout.trim());
  }
  return ids;
}

describe('project choices --set', () => {
  it('sets the filter a file gives, keeps it where a file leaves it out, and turns it off with null', async () => {
    const filter = { field: 'label', value: '1', keep: true };
    const { project, file } = withFile({ filter });
    await set(project, file);
    expect((await choices(project)).filter).toEqual(filter);
    fs.writeFileSync(file, JSON.stringify({ removeComments: false }));
    await set(project, file);
    expect(await choices(project)).toMatchObject({ filter, removeComments: false });
    fs.writeFileSync(file, JSON.stringify({ filter: null }));
    await set(project, file);
    expect((await choices(project)).filter).toBeUndefined();
  });

  it('takes back the choices that it prints', async () => {
    const { project, file } = withFile({});
    const printed = await choices(project);
    fs.writeFileSync(file, JSON.stringify(printed));
    await set(project, file);
    expect(await choices(project)).toEqual(printed);
  });

  it('sets the front and back matter of the format, locks the front matter, and takes each off', async () => {
    const { project, file } = withFile({});
    const [front, back] = await folders(project, 'Front', 'Back');
    const change = async (given: object) => {
      fs.writeFileSync(file, JSON.stringify(given));
      await set(project, file);
      const { frontMatter, backMatter, lockFrontMatter, lockBackMatter } = await choices(project);
      return { frontMatter, backMatter, lockFrontMatter, lockBackMatter };
    };
    expect(await change({ frontMatter: front, backMatter: back })).toEqual({
      frontMatter: front,
      backMatter: back,
      lockFrontMatter: false,
      lockBackMatter: false,
    });
    expect((await change({ lockFrontMatter: true })).lockFrontMatter).toBe(true);
    expect(await change({ frontMatter: null, backMatter: null })).toEqual({
      lockFrontMatter: true,
      lockBackMatter: false,
    });
    // Without the lock, the front matter is again the one that the file types share.
    expect(await change({ lockFrontMatter: false })).toEqual({
      frontMatter: front,
      lockFrontMatter: false,
      lockBackMatter: false,
    });
    expect((await change({ lockBackMatter: true })).lockBackMatter).toBe(true);
    expect((await change({ lockBackMatter: false })).lockBackMatter).toBe(false);
  });

  it('refuses matter that a compile can not add, and changes nothing', async () => {
    const { project, file } = withFile({});
    const [front, trashed] = await folders(project, 'Front', 'Old');
    const { stdout } = await streams(tool, ['binder', 'show', project]);
    const binder: StructureItem[] = JSON.parse(stdout);
    const draft = binder.find(({ type }) => type === 'DraftFolder')!;
    const text = draft.children.find(({ type }) => type === 'Text')!;
    await streams(tool, ['item', 'trash', project, `id:${trashed}`]);
    const before = await choices(project);
    for (const [given, why] of [
      [{ frontMatter: 'NONE' }, 'The project has no item with the ID NONE.'],
      [{ frontMatter: draft.id }, "The Draft folder always compiles, so it can't be front"],
      [{ backMatter: text.id }, `The item with the ID ${text.id} is not a folder`],
      [{ backMatter: trashed }, `The folder with the ID ${trashed} is in the Trash.`],
      [{ frontMatter: front, backMatter: front }, "can't be both the front matter and the back"],
    ] as const) {
      fs.writeFileSync(file, JSON.stringify({ ...given, removeComments: false }));
      const rest = ['project', 'choices', project, '--set', file];
      expect(await told(tool, rest, EXIT.failed)).toContain(why);
      expect(await choices(project)).toEqual(before);
    }
  });

  it('takes back the matter that it prints, though its folder went to the Trash', async () => {
    const { project, file } = withFile({});
    const [front] = await folders(project, 'Front');
    fs.writeFileSync(file, JSON.stringify({ frontMatter: front }));
    await set(project, file);
    await streams(tool, ['item', 'trash', project, `id:${front}`]);
    const printed = await choices(project);
    expect(printed.frontMatter).toBe(front);
    fs.writeFileSync(file, JSON.stringify({ ...printed, removeComments: false }));
    await set(project, file);
    expect(await choices(project)).toEqual({ ...printed, removeComments: false });
  });

  it('prints no Table of Contents settings that the project does not hold, and refuses them', async () => {
    const { project, file } = withFile({ tableOfContents: { depth: 2 } });
    const settings = path.join(project, 'Settings', 'compile.xml');
    const held = fs.readFileSync(settings, 'utf8').replace(/<Ebook>[^]*<\/Ebook>/, '');
    fs.writeFileSync(settings, held);
    expect(await choices(project)).not.toHaveProperty('tableOfContents');
    const rest = ['project', 'choices', project, '--set', file];
    expect(await told(tool, rest, EXIT.failed)).toContain('have no Table of Contents settings.');
    expect(fs.readFileSync(settings, 'utf8')).toBe(held);
  });

  it('sets Contents Depth and the other Table of Contents settings, each alone', async () => {
    const { project, file } = withFile({ tableOfContents: { depth: 2 } });
    const { tableOfContents: was } = await choices(project);
    await set(project, file);
    expect((await choices(project)).tableOfContents).toEqual({ ...was, depth: 2 });
    const all = {
      generate: !was.generate,
      depth: 4,
      title: 'In this book',
      flat: true,
      boldTopLevel: true,
    };
    fs.writeFileSync(file, JSON.stringify({ tableOfContents: all }));
    await set(project, file);
    expect((await choices(project)).tableOfContents).toEqual(all);
    fs.writeFileSync(file, JSON.stringify({ tableOfContents: { depth: 7 } }));
    expect(await told(tool, ['project', 'choices', project, '--set', file])).toContain(
      'tableOfContents.depth in --set',
    );
    expect((await choices(project)).tableOfContents).toEqual(all);
  });

  it('writes no Generate where the table of contents is off, as the compile settings hold it', async () => {
    const { project, file } = withFile({ tableOfContents: { generate: false } });
    const settings = path.join(project, 'Settings', 'compile.xml');
    const held = fs.readFileSync(settings, 'utf8');
    await set(project, file);
    const off = fs.readFileSync(settings, 'utf8');
    expect(off).toBe(held.replace('<HTML Generate="Yes">', '<HTML>'));
    expect((await choices(project)).tableOfContents).toMatchObject({ generate: false });
    fs.writeFileSync(file, JSON.stringify({ tableOfContents: { generate: true } }));
    await set(project, file);
    expect(fs.readFileSync(settings, 'utf8')).toBe(held);
  });

  it('prints the matter that every file type shares, where nothing chooses the type', async () => {
    const { project, file } = withFile({});
    const [front] = await folders(project, 'Front');
    fs.writeFileSync(file, JSON.stringify({ frontMatter: front }));
    await set(project, file);
    const formats = path.join(project, 'Settings', 'Compile Formats');
    for (const name of fs.readdirSync(formats)) {
      const held = fs.readFileSync(path.join(formats, name), 'utf8');
      const types = held.replace('<Type>mmd</Type>', '<Type>mmd-latex</Type><Type>mmd-html</Type>');
      fs.writeFileSync(path.join(formats, name), types);
    }
    expect(await choices(project)).toMatchObject({ frontMatter: front, lockFrontMatter: false });
  });

  it('prints no matter for a project with no format to compile with', async () => {
    const { project } = withFile({});
    fs.rmSync(path.join(project, 'Settings', 'Compile Formats'), { recursive: true, force: true });
    const printed = await choices(project);
    expect(printed).not.toHaveProperty('lockFrontMatter');
    expect(
      await told(tool, ['project', 'choices', project, '--format', 'None'], EXIT.notFound),
    ).toContain('Compile format not found: None.');
  });

  it('refuses a format that the project does not have, whatever the file changes', async () => {
    const { project, file } = withFile({ removeComments: false });
    const before = await choices(project);
    const rest = ['project', 'choices', project, '--set', file, '--format', 'None'];
    expect(await told(tool, rest, EXIT.notFound)).toContain('Compile format not found: None.');
    expect(await choices(project)).toEqual(before);
  });

  it('refuses a file type that the format named does not have', async () => {
    const { project, file } = withFile({ removeComments: false });
    const before = await choices(project);
    const named = ['--format', 'Fixture-MultiMarkdown', '--file-type', 'pandoc-epub'];
    const rest = ['project', 'choices', project, '--set', file, ...named];
    expect(await told(tool, rest, EXIT.usage)).toContain('pandoc-epub');
    expect(await choices(project)).toEqual(before);
  });

  it('refuses each value and key that the choices do not take, with exit 2, and changes nothing', async () => {
    const { project, file } = withFile({
      scope: 'Some',
      scopee: 1,
      filter: { field: 'label', value: '1', extra: 2 },
      replacements: [{ replace: 'a', with: 'b', regx: true }],
      metadata: [{ key: 'A' }, { key: 'B', value: 'b', note: 'x' }],
    });
    const before = await choices(project);
    expect(await told(tool, ['project', 'choices', project, '--set', file])).toBe(
      'scriv-tools project choices needs metadata.0.value in --set. ' +
        'scope in --set takes Included, Excluded, or All, not Some. ' +
        'filter in --set is wrong: a filter has no extra. ' +
        'metadata.1 in --set is wrong: a metadata value has no note. ' +
        'replacements.0 in --set is wrong: a replacement has no regx. ' +
        '--set is wrong: the compile panel has no scopee.\n\n' +
        '  --set  A JSON file with some or all of the choices, in the form that this command prints. ' +
        'The choices in the file change, and the command saves the project. ' +
        'null takes off the filter, the front matter or the back matter.\n\n' +
        'Run scriv-tools project choices --help to see its arguments and options.\n',
    );
    expect(await choices(project)).toEqual(before);
  });
});
