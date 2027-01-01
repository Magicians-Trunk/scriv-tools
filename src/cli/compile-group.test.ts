import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { streams } from '../../test/cli-streams.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { tool } from './main.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

// Scrivener's own project, with the settings it saved: every group box ticked, and a filter that
// keeps the items of Sitting Collection, Alpha and Gamma.
const SITTING = heldFixture('sitting-groups.scriv');
const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'compile-group-'));

/** The binder selection Scrivener saved in the sitting: Beta and Gamma. */
const SELECTED =
  '<?xml version="1.0" encoding="UTF-8"?>\n<UIStates>\n    <Binder Show="Yes">\n        <Selection>\n' +
  '            <ItemID>35B124B0-4E66-402C-8828-656F46CE0E09</ItemID>\n' +
  '            <ItemID>7A95AB55-7BA6-4E27-A13A-44467A54E007</ItemID>\n' +
  '        </Selection>\n    </Binder>\n</UIStates>\n';

let made = 0;
/** A copy of the sitting's project, with the binder selection it saved when `selected`. */
function sitting(selected = true): string {
  made += 1;
  const project = SITTING.writeTo(path.join(folder, `${made}.scriv`));
  if (selected) {
    fs.writeFileSync(path.join(project, 'Settings', 'ui-common.xml'), SELECTED);
  }
  return project;
}

/** The ID of the project's Research folder, which is outside the Draft folder. */
function outsideDraft(): string {
  const scrivx = fs.readFileSync(path.join(sitting(), 'sitting-groups.scrivx'), 'utf8');
  return /<BinderItem UUID="([^"]+)" Type="ResearchFolder"/.exec(scrivx)![1]!;
}

/** What `compile --group` writes on stdout and stderr, and its exit code. */
const compiled = (group: string, project = sitting()) =>
  streams(tool, ['project', 'compile', project, '--group', group]);

/** The project, once its filter keeps the current selection. */
function filtering(project: string): string {
  const file = path.join(project, 'Settings', 'compile.xml');
  const filter = '<Filter State="On" Exclude="No" Type="CurrentSelection"/>';
  const changed = fs.readFileSync(file, 'utf8').replace(/<Filter[^]*?<\/Filter>/, filter);
  expect(changed).toContain(filter);
  fs.writeFileSync(file, changed);
  return project;
}

/** The project, once its window state is damaged. */
function damaged(project: string): string {
  fs.writeFileSync(path.join(project, 'Settings', 'ui-common.xml'), '<UIStates><Binder');
  return project;
}

/** The project, once it keeps this compile group. */
function keeping(project: string, kept: string): string {
  const file = path.join(project, 'Settings', 'compile.xml');
  const changed = fs.readFileSync(file, 'utf8').replace(/<Filter/, `${kept}<Filter`);
  expect(changed).toContain(kept);
  fs.writeFileSync(file, changed);
  return project;
}

/** What `compile` with no `--group` writes. */
const compiledKept = (kept: string, selected = true, ...options: string[]) =>
  streams(tool, ['project', 'compile', keeping(sitting(selected), kept), ...options]);

/** The folder Part Two, as the project keeps it. */
const PART_TWO =
  '<CompileGroup Type="BinderItem">54C28CCC-1E87-4C18-9FCE-EBF21449B1DF</CompileGroup>';
/** What a compile says of a group that it takes from the project. */
const taken = (what: string) =>
  `The project keeps ${what} as its compile group, and the command takes that group. Give --group draft for the whole Draft folder.`;

describe('compile with no --group', () => {
  it.each([
    ['a container', 'BinderItem', '54C28CCC-1E87-4C18-9FCE-EBF21449B1DF', 'path:Draft/Part Two'],
    [
      'a collection',
      'Collection',
      '40BEAB08-0F66-4374-8647-E23C8864FAEC',
      'collection:Sitting Collection',
    ],
  ])('takes %s that the project keeps', async (_name, type, id, group) => {
    const { stdout } = await compiledKept(`<CompileGroup Type="${type}">${id}</CompileGroup>`);
    expect(stdout).toBe((await compiled(group)).stdout);
    expect(stdout).not.toBe((await compiled('draft')).stdout);
  });

  it('takes the items selected in the binder where the project keeps Current Selection', async () => {
    const kept = '<CompileGroup Type="Selection"/>';
    expect((await compiledKept(kept)).stdout).toBe((await compiled('selection')).stdout);
    const { stderr, exit } = await compiledKept(kept, false);
    expect(stderr).toContain('Give --group draft for the Draft folder.');
    expect(exit).toBe(EXIT.usage);
  });

  it.each([
    ['a folder', PART_TWO, '"Part Two"'],
    [
      'a collection',
      '<CompileGroup Type="Collection">40BEAB08-0F66-4374-8647-E23C8864FAEC</CompileGroup>',
      'the collection "Sitting Collection"',
    ],
    ['the selection', '<CompileGroup Type="Selection"/>', 'the items selected in the binder'],
  ])(
    'names %s that the project keeps, and the way to the Draft folder',
    async (_name, kept, what) => {
      expect((await compiledKept(kept)).stderr).toContain(taken(what));
      const output = path.join(folder, 'kept.md');
      const { stdout } = await compiledKept(kept, true, '-o', output, '--dry-run', '--json');
      expect(JSON.parse(stdout).warnings).toContainEqual({ message: taken(what) });
    },
  );

  it('says nothing of a group where the command names one, or the project keeps none', async () => {
    const said = 'as its compile group';
    expect((await compiledKept(PART_TWO, true, '--group', 'draft')).stderr).not.toContain(said);
    expect((await streams(tool, ['project', 'compile', sitting()])).stderr).not.toContain(said);
  });

  it.each([
    ['a folder that is gone', '<CompileGroup Type="BinderItem">GONE</CompileGroup>', 'a folder'],
    [
      'a folder outside the Draft folder',
      `<CompileGroup Type="BinderItem">${outsideDraft()}</CompileGroup>`,
      'a folder',
    ],
    [
      'a collection that is gone',
      '<CompileGroup Type="Collection">GONE</CompileGroup>',
      'a collection',
    ],
  ])('stops on %s, and offers the Draft folder', async (_name, kept, what) => {
    const { stdout, stderr, exit } = await compiledKept(kept);
    expect(stdout).toBe('');
    expect(stderr).toContain(`The project keeps ${what} as its compile group, and `);
    expect(stderr).toContain('Give --group draft for the whole Draft folder');
    expect(exit).toBe(EXIT.notFound);
  });

  it('stops on a kept group of a type that it does not know', async () => {
    const { stderr } = await compiledKept('<CompileGroup Type="Shelf">1</CompileGroup>');
    expect(stderr).toContain('a compile group of the type "Shelf". Give --group');
  });
});

describe('a compile with nothing in it', () => {
  it('stops, and says what leaves the documents out, where no matter goes in', async () => {
    const project = sitting();
    const file = path.join(project, 'Settings', 'compile.xml');
    const held = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(
      file,
      held
        .replace(/<CollectionID>[^<]*/, '<CollectionID>GONE')
        .replaceAll(/(<Default(?:Front|Back)Matter) Add="Yes"/g, '$1'),
    );
    const { stdout, stderr, exit } = await compiled('draft', project);
    expect(stdout).toBe('');
    expect(stderr).toContain(
      'There is nothing to compile. The filter leaves no document to compile.',
    );
    expect(exit).not.toBe(EXIT.done);
  });
});

describe('compile --group', () => {
  it('takes the items selected in the binder, which the filter narrows', async () => {
    const { stdout } = await compiled('selection');
    expect(stdout).toBe('Title: Sitting Groups  \nAuthor:\n\n## 1. Gamma ##\n\nGamma text.');
  });

  it('takes a collection by its title', async () => {
    const { stdout } = await compiled('collection:Sitting Collection');
    expect(stdout).toContain('# 1. Title Page #\n\nFront matter page.\n\n# 2. Alpha #');
    expect(stdout).toContain('# 3. Gamma #');
  });

  it('takes a container by a selector, and the Draft folder by draft', async () => {
    const container = await compiled('path:Draft/Part Two');
    expect(container.stdout).toContain('# 1. Title Page #');
    expect(container.stdout).toContain('## 2. Gamma ##');
    expect(container.stdout).not.toContain('Alpha');
    const draft = await compiled('draft');
    expect(draft.stdout).toBe((await streams(tool, ['project', 'compile', sitting()])).stdout);
  });

  it.each([
    [
      'a document with none inside it',
      'path:Draft/Part One/Alpha',
      'names an item that is not a folder',
      EXIT.usage,
    ],
    [
      'an item outside the Draft folder',
      'path:Front Matter',
      'names an item that is not a folder',
      EXIT.usage,
    ],
    [
      'a collection the project does not have',
      'collection:Nope',
      'Its collections are: Search Results, Sitting Collection.',
      EXIT.notFound,
    ],
    ['a text form alone, which names no item', 'text:Gamma', 'selector', EXIT.usage],
  ])('refuses %s', async (_case, group, message, code) => {
    const { stderr, exit } = await compiled(group);
    expect(stderr).toContain(message);
    expect(exit).toBe(code);
  });

  it('gives a filter on the current selection the items that the project saved', async () => {
    const { stdout } = await compiled('draft', filtering(sitting()));
    expect(stdout).toContain('Gamma text.');
    expect(stdout).not.toContain('Alpha');
    const { stderr } = await compiled('draft', filtering(sitting(false)));
    expect(stderr).toContain('the project saved no selection. Select documents in the binder');
  });

  it('refuses a selection when the project saved none', async () => {
    const { stderr, exit } = await compiled('selection', sitting(false));
    expect(stderr).toContain(
      '--group selection takes the items selected in the binder, and the project saved none.',
    );
    expect(exit).toBe(EXIT.usage);
  });

  it('reads the selection of a damaged window state only where the filter goes by it', async () => {
    const { stdout, exit } = await compiled('draft', damaged(sitting(false)));
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain('Gamma text.');
    const stopped = await compiled('draft', damaged(filtering(sitting(false))));
    expect(stopped.exit).not.toBe(EXIT.done);
  });

  it('reads one document whatever the contents filter is', async () => {
    const GAMMA = '7A95AB55-7BA6-4E27-A13A-44467A54E007';
    const read = async (project: string) =>
      await streams(tool, ['item', 'read', project, `id:${GAMMA}`]);
    for (const project of [filtering(sitting()), filtering(sitting(false))]) {
      const { stdout, exit } = await read(project);
      expect(stdout).toContain('Gamma text.');
      expect(exit).toBe(EXIT.done);
    }
  });
});
