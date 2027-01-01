import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { STYLES, fixtureOnDisk } from '../../test/fixture.ts';
import { link, rtfDocument } from '../../test/rtf-builder.ts';
import { setCompileChoices } from '../compile/compile-choices.ts';
import { readDocumentText } from '../document/document.ts';
import { draftFolder, findItem, indexBinder } from '../project/project.ts';
import { filesUnderAsync } from '../project/files.ts';
import { diskCalls } from '../project/local-files.ts';
import { OPEN_IN_SCRIVENER, saveProject } from '../project/save.ts';
import { LeftoverWritesError, WRITING } from '../project/sitting-files.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import type { Tool } from '@magicians/command-line/tool';
import { openProject } from '../project/open-project.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** A project whose compile leaves out the label Draft Two, which its list gives the ID `id`. */
async function filtering(id: string, page: string) {
  const dir = fixtureOnDisk({
    items: [{ id: page, title: page, text: 'Words.' }],
    scrivx: (scrivx) => void scrivx.labelSettings.labels.push({ id, name: 'Draft Two' }),
  });
  const made = await openProject(dir);
  await setCompileChoices(made, { filter: { field: 'label', value: id } });
  await saveProject(made);
  return dir;
}

/**
 * The source: a Chapter folder holding a Scene in the Marked style, formatted otherwise than the
 * target's and written as a code span, with a label the target lacks, and a bookmark and a link
 * to an item left behind.
 */
async function source() {
  const dir = fixtureOnDisk({
    items: [
      {
        id: 'CHAPTER',
        title: 'Chapter',
        type: 'Folder',
        children: [
          {
            id: 'SCENE',
            title: 'Scene',
            text: `Words, ${link('scrivlnk://ASIDE', 'aside')}.`,
            styles: [STYLES.marked],
          },
        ],
      },
      { id: 'ASIDE', title: 'Aside' },
    ],
    scrivx: (scrivx) => {
      scrivx.labelSettings.labels.push({ id: '7', name: 'Draft Two' });
      const scene = scrivx.binder[0]!.children[0]!.children[0]!;
      scene.bookmarks = [{ binderId: 'ASIDE', title: '' }];
      scene.metadata!.labelId = '7';
    },
    format: (format) => void (format.mmd!.codeSpanId = 'F-MARKED'),
  });
  const project = await openProject(dir);
  const marked = project.styles.find(({ id }) => id === STYLES.marked)!;
  marked.format = readDocumentText(rtfDocument('\\pard\\sa480\\pardirnatural Attributes'));
  await saveProject(project);
  return dir;
}

/** The target: it already uses the Scene's ID, and converts links. */
const target = () =>
  fixtureOnDisk({
    items: [
      { id: 'SCENE', title: 'Taken' },
      { id: 'HOME', title: 'Home', type: 'Folder' },
    ],
    compile: (settings) => void (settings.projectSettings.options.convertLinksToMmd = true),
  });

describe('scriv-tools item copy', () => {
  it('copies a section under an item of another project, and tells what it did', async () => {
    const into = target();
    const { stdout, stderr } = await ran(
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      into,
      '--to',
      'path:Draft/Home',
    );
    expect(stdout).toBe('CHAPTER\n');
    const lines = stderr.split('\n').filter((line) => !line.startsWith('/'));
    const renamed = findItem(indexBinder((await openProject(into)).binder), 'CHAPTER').children[0]!
      .id;
    expect(lines).toEqual([
      `The target project already uses the binder ID SCENE. The copy has the ID ${renamed}.`,
      'Added labels: "Draft Two".',
      'The target project has these names with different formatting, so the copy adds them with a number in brackets: "Marked (2)" (for "Marked").',
      'Removed 1 bookmark to an item that the command did not copy.',
      'Removed 1 link to an item that the command did not copy. The text of the link stays.',
      'The compile format of the target project uses a different style for its code span. In the target, the compile does not write "Marked (2)" as a code span.',
      'These compile settings apply to the whole compile, and are different in the two projects. The copy can compile differently in the target: Write links as MultiMarkdown (compile panel).',
      '',
    ]);
    expect(stderr).toContain(path.join(into, `Files/Data/${renamed}/content.rtf`));
  });

  it('lists no file that it writes and then removes, such as a list of styles that no text uses', async () => {
    const into = target();
    const args = ['item', 'copy', await source(), 'id:CHAPTER', into, '--to', 'path:Draft/Home'];
    const { written, removed } = JSON.parse((await ran(...args, '--json')).stdout);
    expect(written.filter((file: string) => !fs.existsSync(file))).toEqual([]);
    expect(removed).toEqual([]);
  });

  it('compares the compile filter by the name of its label, where the projects number it otherwise', async () => {
    const into = await filtering('8', 'HOME');
    const { stderr } = await ran(
      'item',
      'copy',
      await filtering('7', 'PAGE'),
      'id:PAGE',
      into,
      '--to',
      'path:Draft/HOME',
    );
    expect(stderr).not.toContain('Filter (compile panel)');
  });

  it('tells the fields, statuses, keywords and choices it added, and what it left out, by count', async () => {
    const from = fixtureOnDisk({
      items: [
        {
          id: 'SCENE',
          title: 'Scene',
          custom: { owner: 'Ada', place: '2' },
          text: `${link('scrivlnk://ASIDE', 'One')} and ${link('scrivlnk://NOTE', 'two')}.`,
        },
        { id: 'ASIDE', title: 'Aside' },
        { id: 'NOTE', title: 'Note' },
      ],
      scrivx: (scrivx) => {
        scrivx.customFields.push({ id: 'owner', type: 'Text', title: 'Owner' });
        scrivx.customFields
          .find(({ id }) => id === 'place')!
          .listOptions!.options.push({ id: '2', name: 'Shader' });
        scrivx.statusSettings.statuses.push({ id: '8', name: 'Review' });
        scrivx.keywords = [{ id: 'K1', title: 'Setup', color: [1, 0, 0], children: [] }];
        const scene = scrivx.binder[0]!.children[0]!;
        scene.metadata!.statusId = '8';
        scene.keywords = ['K1'];
        scene.bookmarks = [
          { binderId: 'ASIDE', title: '' },
          { binderId: 'NOTE', title: '' },
        ];
      },
    });
    const into = fixtureOnDisk({ items: [{ id: 'HOME', title: 'Home', type: 'Folder' }] });
    // Scrivener leaves this lock while it has the project open.
    fs.writeFileSync(path.join(into, 'Files', 'user.lock'), '');
    const { stdout, stderr } = await ran('item', 'copy', from, 'id:SCENE', into, '--to', 'id:HOME');
    expect(stdout).toBe('SCENE\n');
    expect(stderr.split('\n').filter((line) => !line.startsWith('/'))).toEqual([
      OPEN_IN_SCRIVENER,
      'Added custom fields: "Owner".',
      'Added statuses: "Review".',
      'Added keywords: "Setup".',
      'Added list choices: "Shader" (in "Place").',
      'Removed 2 bookmarks to items that the command did not copy.',
      'Removed 2 links to items that the command did not copy. The text of each link stays.',
      '',
    ]);
  });

  it('tells only the files and the ID, when the copy needed nothing more', async () => {
    const from = fixtureOnDisk({ items: [{ id: 'SCENE', title: 'Scene', text: 'Words.' }] });
    const into = fixtureOnDisk({ items: [{ id: 'HOME', title: 'Home', type: 'Folder' }] });
    const { stdout, stderr } = await ran('item', 'copy', from, 'id:SCENE', into, '--to', 'id:HOME');
    expect(stdout).toBe('SCENE\n');
    expect(stderr.split('\n').filter((line) => !line.startsWith('/'))).toEqual(['']);
    expect(stderr).toContain(path.join(into, 'Files/Data/SCENE/content.rtf'));
  });

  it('replaces an item of another project in its place', async () => {
    const into = fixtureOnDisk({
      items: [
        { id: 'OLD', title: 'Old' },
        { id: 'NEXT', title: 'Next' },
      ],
    });
    const { stdout } = await ran(
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      into,
      '--replace',
      'id:OLD',
      '--yes',
    );
    expect(stdout).toBe('CHAPTER\n');
    const titles = draftFolder(await openProject(into)).children.map(({ title }) => title);
    expect(titles).toEqual(['Chapter', 'Next']);
  });

  it('asks before it replaces an item, and copies nothing without a yes', async () => {
    const into = fixtureOnDisk({ items: [{ id: 'OLD', title: 'Old' }] });
    const args = ['item', 'copy', await source(), 'id:CHAPTER', into, '--replace', 'id:OLD'];
    expect(await told(run.command!, args, EXIT.failed)).toContain(
      'Nothing changed, because there is no terminal for the question. To go ahead, run the command again with --yes.',
    );
    expect(draftFolder(await openProject(into)).children.map(({ id }) => id)).toEqual(['OLD']);
  });

  it("refuses to replace one of the binder's own folders, and copies nothing", async () => {
    const into = fixtureOnDisk({ items: [{ id: 'OLD', title: 'Old' }] });
    const args = ['item', 'copy', await source(), 'id:CHAPTER', into, '--replace', 'id:DRAFT'];
    expect(await told(run.command!, [...args, '--yes'], EXIT.failed)).toContain(
      '"Draft" is one of the binder\'s own folders, which a copy can\'t replace',
    );
    expect(draftFolder(await openProject(into)).children.map(({ id }) => id)).toEqual(['OLD']);
  });

  it('stops on a leftover in the target before it asks to replace an item, and writes nothing', async () => {
    const into = fixtureOnDisk({ items: [{ id: 'OLD', title: 'Old' }] });
    const left = `${into}.0f1e${WRITING}`;
    fs.writeFileSync(left, 'part');
    const before = await filesUnderAsync(diskCalls, into);
    const args = ['item', 'copy', await source(), 'id:CHAPTER', into, '--replace', 'id:OLD'];
    const stderr = await told(run.command!, args, EXIT.failed);
    expect(stderr).toContain(new LeftoverWritesError([left]).message);
    expect(stderr).not.toContain('there is no terminal for the question');
    expect(await filesUnderAsync(diskCalls, into)).toEqual(before);
  });

  it('marks the leftover that it removes, among the files that it writes', async () => {
    const into = fixtureOnDisk({ items: [] });
    const left = `${into}.0f1e${WRITING}`;
    fs.writeFileSync(left, 'part');
    const args = ['item', 'copy', await source(), 'id:CHAPTER', into, '--to', 'path:Draft'];
    const lines = (await ran(...args, '--remove-leftovers')).stderr.split('\n');
    expect(lines).toContain(path.join(into, 'Fixture.scrivx'));
    expect(lines).toContain(`removed ${left}`);
    expect(lines).not.toContain(left);
    expect(fs.existsSync(left)).toBe(false);
  });

  it('lists each file of the replaced item that its copy, under the same ID, does not have', async () => {
    const items = [{ id: 'SCENE', title: 'Scene', text: 'Words.' }];
    const from = fixtureOnDisk({ items });
    const into = fixtureOnDisk({ items });
    const old = [
      path.join(into, 'Files', 'Data', 'SCENE', 'notes.rtf'),
      path.join(into, 'Files', 'Data', 'SCENE', 'synopsis.txt'),
      path.join(into, 'Snapshots', 'SCENE.snapshots', '2026-11-12-09-30-00-0500.rtf'),
      path.join(into, 'Snapshots', 'SCENE.snapshots', 'index.xml'),
    ];
    for (const file of old) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'old');
    }
    const args = ['item', 'copy', from, 'id:SCENE', into, '--replace', 'id:SCENE', '--yes'];
    const planned = JSON.parse((await ran(...args, '--dry-run', '--json')).stdout);
    expect(planned.removed.toSorted()).toEqual(old);
    expect(old.filter((file) => !fs.existsSync(file))).toEqual([]);
    const plain = (await ran(...args, '--dry-run')).stderr.split('\n');
    expect(plain.filter((line) => line.startsWith('removed ')).toSorted()).toEqual(
      old.map((file) => `removed ${file}`),
    );
    const done = JSON.parse((await ran(...args, '--json')).stdout);
    expect(done.removed.toSorted()).toEqual(old);
    expect(old.filter((file) => fs.existsSync(file))).toEqual([]);
  });

  it('makes a new project of the section', async () => {
    const made = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-')), 'Chapter.scriv');
    const { stdout, stderr } = await ran(
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      made,
      '--new',
    );
    expect(stdout).toBe('CHAPTER\n');
    expect(stderr).toContain(path.join(made, 'Chapter.scrivx'));
    expect(stderr).toContain('Added styles: "Marked".');
    expect(draftFolder(await openProject(made)).children.map(({ id }) => id)).toEqual(['CHAPTER']);
  });

  it('tells of each title that takes other hashes in a new project', async () => {
    const dir = fixtureOnDisk({
      items: [
        {
          id: 'PART',
          title: 'Part',
          section: 'T-HEADING',
          children: [
            {
              id: 'ONE',
              title: 'One',
              section: 'T-HEADING',
              children: [
                { id: 'TWO', title: 'Two', section: 'T-HEADING' },
                { id: 'OUT', title: 'Out', section: 'T-HEADING', include: false },
              ],
            },
          ],
        },
      ],
      format: (format) => {
        format.sectionLayouts[0]!.include = { titles: true, text: true };
      },
    });
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-'));
    const copied = async (id: string) =>
      (await ran('item', 'copy', dir, `id:${id}`, path.join(folder, `${id}.scriv`), '--new'))
        .stderr;
    expect(await copied('ONE')).toContain(
      'The compile writes 2 titles with a different number of hashes than in the source: "One", "Two". Their items are at a different level.',
    );
    expect(await copied('TWO')).toContain(
      'The compile writes the title "Two" with a different number of hashes than in the source. Its item is at a different level.',
    );
    expect(await copied('PART')).not.toContain('hashes');
  });

  it('names the first ten such titles, and with --json all of them', async () => {
    const pages = Array.from({ length: 12 }, (_, at) => ({
      id: `P${at + 1}`,
      title: `Page ${at + 1}`,
      section: 'T-HEADING',
    }));
    const dir = fixtureOnDisk({
      items: [
        {
          id: 'BOOK',
          title: 'Book',
          children: [{ id: 'PART', title: 'Part', section: 'T-HEADING', children: pages }],
        },
      ],
      format: (format) => {
        format.sectionLayouts[0]!.include = { titles: true, text: true };
      },
    });
    const made = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-')), 'Part.scriv');
    const args = ['item', 'copy', dir, 'id:PART', made, '--new'];
    const titles = ['Part', ...pages.map(({ title }) => title)];
    const named = titles.slice(0, 10).map((title) => `"${title}"`);
    expect((await ran(...args, '--dry-run')).stderr).toContain(
      `The compile writes 13 titles with a different number of hashes than in the source: ${named.join(', ')}, and 3 more.`,
    );
    expect(JSON.parse((await ran(...args, '--json')).stdout).titlesRehashed).toEqual(titles);
  });

  it('names an item whose section type the source does not list, and the type that it takes', async () => {
    const dir = fixtureOnDisk({
      items: [
        { id: 'ODD', title: 'Odd', section: 'GONE', text: 'one' },
        { id: 'BARE', title: 'Bare', section: 'GONE', text: 'two', children: [{ id: 'LEAF' }] },
      ],
      scrivx: ({ sectionTypes }) => {
        sectionTypes.definitions = [{ id: 'T-PAGE', name: 'Page' }];
        sectionTypes.levels = { folders: [], containers: [], files: ['T-PAGE'] };
      },
    });
    const folder = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-'));
    const copied = async (id: string) =>
      (await ran('item', 'copy', dir, `id:${id}`, path.join(folder, `${id}.scriv`), '--new'))
        .stderr;
    expect(await copied('ODD')).toContain(
      'The source project does not list the section type of "Odd". In the new project, the item takes the section type "Page".',
    );
    expect(await copied('BARE')).toContain(
      'The source project does not list the section type of "Bare". In the new project, the item takes no section type.',
    );
  });

  it('with --dry-run, copies into no project, and makes none', async () => {
    const into = target();
    const scrivxBefore = fs.readFileSync(path.join(into, 'Fixture.scrivx'), 'utf8');
    const planned = await ran(
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      into,
      '--to',
      'id:HOME',
      '--dry-run',
    );
    expect(planned.stdout).toBe('CHAPTER\n');
    expect(planned.stderr).toContain('The command wrote nothing, because --dry-run was given.');
    expect(fs.readFileSync(path.join(into, 'Fixture.scrivx'), 'utf8')).toBe(scrivxBefore);
    const made = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-')), 'Chapter.scriv');
    const json = await ran(
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      made,
      '--new',
      '--dry-run',
      '--json',
    );
    const result = JSON.parse(json.stdout);
    expect(result).toMatchObject({ id: 'CHAPTER', dryRun: true, removed: [] });
    expect(result.written).toContain(path.join(made, 'Chapter.scrivx'));
    expect(result.warnings).toContain('Added styles: "Marked".');
    expect(fs.existsSync(made)).toBe(false);
  });

  it('takes one of --to, --replace or --new', async () => {
    const into = target();
    expect(
      await told(run.command!, ['item', 'copy', await source(), 'id:CHAPTER', into]),
    ).toContain('Give one of --to, --replace or --new.');
    expect(
      await told(run.command!, [
        'item',
        'copy',
        await source(),
        'id:CHAPTER',
        into,
        '--to',
        'id:HOME',
        '--new',
      ]),
    ).toContain('Give one of --to, --replace or --new.');
  });

  it('refuses --new without a .scriv folder, and --replace with --index', async () => {
    expect(
      await told(run.command!, ['item', 'copy', await source(), 'id:CHAPTER', 'Chapter', '--new']),
    ).toContain(
      'With --new, the target is the .scriv folder to make. Chapter is not a .scriv folder.',
    );
    const into = target();
    const args = [
      'item',
      'copy',
      await source(),
      'id:CHAPTER',
      into,
      '--replace',
      'id:HOME',
      '--index',
      '0',
    ];
    expect(await told(run.command!, args)).toContain('Do not use --index with --replace.');
    const made = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-')), 'Chapter.scriv');
    expect(
      await told(run.command!, [
        'item',
        'copy',
        await source(),
        'id:CHAPTER',
        made,
        '--new',
        '--index',
        '0',
      ]),
    ).toContain('Do not use --index with --new.');
    expect(
      await told(run.command!, [
        'item',
        'copy',
        await source(),
        'id:CHAPTER',
        made,
        '--new',
        '--remove-leftovers',
      ]),
    ).toContain('Do not use --remove-leftovers with --new.');
    expect(fs.existsSync(made)).toBe(false);
  });

  it('with --new, stops on a project already there, also with --dry-run', async () => {
    const made = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-copy-')), 'Chapter.scriv');
    fs.mkdirSync(made);
    const line = ['item', 'copy', await source(), 'id:CHAPTER', made, '--new'];
    for (const args of [line, [...line, '--dry-run']]) {
      expect(await refused(ran(...args), EXIT.alreadyThere)).toContain(`${made} is already there.`);
    }
    expect(fs.readdirSync(made)).toEqual([]);
  });
});
