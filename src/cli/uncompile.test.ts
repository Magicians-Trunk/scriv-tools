import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { remove } from 'isomorphic-git';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { disk } from '@magicians/filesystem/disk';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { initRepo, outsideRepo, scratchFolder, stage } from '../../test/disk-repos.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { atTerminal, terminalBack, typed } from '../../test/typed-terminal.ts';
import { fixtureFiles, fixtureOnDisk, separators, STYLES } from '../../test/fixture.ts';
import { onDisk } from '../../test/memory-node-fs.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { Snapshot } from '../project/snapshots.ts';
import { MOST_BYTES } from '../git/moved-files.ts';
import { projectUncompileArgs, projectUncompileInput, runProjectUncompile } from './uncompile.ts';
import { defineInputCommand } from './input-command.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { orderWith } from '../../test/compile-orders.ts';
import { openProject } from '../project/open-project.ts';
import { flatten } from '../project/project.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { UNCOMPILE_SNAPSHOT } from '../compile/apply-change-set.ts';
import { assigned, layouts, LINKS, multiMarkdown } from '../../test/compile-project.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { reasonText } from '../compile/reason-text.ts';
import { linkAddress } from '../rtf/link-target.ts';
import { fencedBy, OTHER_FORMAT, secondFormat } from '../../test/fence-languages-project.ts';
import { footnote, LIST, PARA, listItem } from '../../test/rtf-builder.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import {
  committed,
  compiledNow,
  draftTitles,
  edit,
  FILED,
  ITEMS,
  lossy,
  paragraphsOf,
  parsed,
  scrivTools,
  trashTitles,
} from '../../test/committed-files.ts';
import type { ItemParagraphs } from '../markdown/item-forms.ts';
import type { Content } from '../compile/compile-xml.ts';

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

afterEach(() => {
  terminalBack();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** How many characters of its end a damaged format's file lacks. */
const DAMAGE = 20;

/** The fixture's format, with this text before and after its Code Block. */
const fencedWith =
  (prefix: string, suffix: string): NonNullable<FixtureOptions['format']> =>
  (format) =>
    fencedBy(prefix, suffix)(
      format.styles!.find(({ name }) => name === 'Code Block')!,
      format,
    );

/** The fixture's format, with its Code Block in a fence of backticks on lines of their own. */
const fenced = fencedWith('```\n', '\n```');

/** That format, which writes each document's notes after its text. */
const withNotes: NonNullable<FixtureOptions['format']> = (format) => {
  bare(format);
  layouts(format).textSection.include = { text: true, notes: true };
  fenced(format);
};

/** The fixture's format, which writes titles, with its Code Block in a fence that has no line break. */
const openFence: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = {};
  fencedWith('```', '```')(format);
};

/** Compile settings that keep footnotes, with a row of metadata that names the language. */
const withNotesAndLang: FixtureOptions['compile'] = ({ projectSettings }) => {
  projectSettings.options.removeFootnotes = false;
  projectSettings.metadata!.mmd = [{ key: 'Lang', value: 'en-GB' }];
};

/** The fixture's format, with a custom separator between its documents. */
const ruled: FixtureOptions['format'] = (format) => {
  format.separatorSettings.textSeparators = separators('Custom');
  format.separatorSettings.textSeparators.between.text = '§';
};

/** A committed project whose own format is `format`, and another format with no fence. */
async function committedBeside(
  format: FixtureOptions['format'],
  change: Parameters<typeof secondFormat>[1] = (style) => void (style.prefix = ''),
  damaged = false,
) {
  const made = await committed(FILED, { filed: true, fixture: { format } });
  const written = await secondFormat(await openProject(made.dir), change);
  const text = damaged ? written.slice(0, -DAMAGE) : written;
  const folder = path.dirname(made.dir);
  const file = path.relative(folder, path.join(made.dir, OTHER_FORMAT));
  await commitFiles(folder, { [file]: text }, 'Another format');
  return made;
}

/** A copy of the project's compile format outside it, which can take no style of a new file. */
function outsideFormat(dir: string): string {
  const copy = path.join(path.dirname(dir), 'Outside.scrformat');
  fs.copyFileSync(path.join(dir, 'Settings', 'Compile Formats', 'Fixture-Format.scrformat'), copy);
  return copy;
}

/** The binder IDs of Chapter One and Chapter Two in the fixture basic.scriv. */
const CHAPTER_ONE = 'FB3F99B8-AC21-456B-8819-6D8DB0630B6C';
const CHAPTER_TWO = '48447BAA-FC9B-46E9-AED9-A5930020DA70';

/** The fixture basic.scriv, read once. */
const BASIC = heldFixture('basic.scriv');

/**
 * A git repository that holds the fixture basic.scriv at its last commit, and its compile beside
 * it, `out.md`.
 */
async function committedBasic() {
  const folder = scratchFolder('scriv-uncompile-basic');
  await initRepo(folder);
  const dir = BASIC.writeTo(path.join(folder, 'basic.scriv'));
  await stage(folder, 'basic.scriv');
  await commitFiles(folder, {}, 'The project');
  const output = path.join(folder, 'out.md');
  await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
  return { dir, output };
}

/** A list style that the format writes no text for, as Scrivener's Bulleted style is. */
const LIST_STYLES: FixtureOptions['styles'] = [
  { name: 'Bulleted', id: 'S-BULLETED', type: 'Para', lists: ['{disc}'] },
];

/** A with a list of two bullets after its first paragraph, and B. */
const LISTED: ItemSpec[] = [
  {
    id: 'A',
    title: 'Alpha',
    text: `Intro${PARA}${PARA}${LIST}${listItem(1, 0, '•', 'one')}${listItem(1, 0, '•', 'two')}`,
  },
  ITEMS[1]!,
];

/** Gives each section type As-Is, which writes an item's text alone. */
const asIs: FixtureOptions['compile'] = (settings) => {
  for (const each of assigned(settings)) {
    each.layoutId = AS_IS_LAYOUT;
  }
};

/** The Source step's settings that pair moved files by the files on the disk. */
const BY_WORKING_TREE: SourceSettings = {
  rules: {},
  movedFiles: { compareWith: 'working-tree' },
};

/** `project uncompile`, given an order whose Source step pairs moved files by the working tree. */
const WORKING_TREE = defineInputCommand({
  name: 'scriv-tools project uncompile',
  meta: { description: 'Uncompiles by a working tree.' },
  args: projectUncompileArgs,
  input: projectUncompileInput,
  run: (_context, args) =>
    runProjectUncompile(args, {
      files: [],
      source: () => Promise.resolve(BY_WORKING_TREE),
      ordered: async (model) => ({ ...model, order: await orderWith(model, BY_WORKING_TREE) }),
    }),
});

/** Two files alike that moved, so that each can have the other's name. */
async function twoMoved() {
  const { dir, output } = await committed(
    FILED.map((item) => ({ ...item, title: 'Same', text: 'Same words' })),
    { filed: true, fixture: { compile: asIs } },
  );
  await stage(path.dirname(dir), '.');
  await commitFiles(path.dirname(dir), {}, 'The compiled files');
  fs.mkdirSync(path.join(output, 'in'));
  for (const name of ['a.md', 'b.md']) {
    fs.renameSync(path.join(output, name), path.join(output, 'in', name));
  }
  const uncompile = (...options: string[]) =>
    streams(WORKING_TREE, [dir, '-o', output, ...options]);
  return { dir, output, uncompile };
}

/** The TargetFile of each item, by its ID. */
async function targets(dir: string) {
  const { binder } = await openProject(dir);
  return Object.fromEntries(
    flatten(binder).flatMap(({ id, metadata }) =>
      metadata?.custom.targetfile ? [[id, metadata.custom.targetfile]] : [],
    ),
  );
}

/** The question that the command asks of the tie of `output`. */
const question = (output: string) =>
  `${output}: the heading of "Beta" changed to "Bravo", and its text changed too. Which fix?\n  1. Rename "Beta" to "Bravo", with the new text.\n  2. Move "Beta" to the Trash, and put a new document "Bravo" in its place.\n  3. Leave it, and change neither.\n[1-3] `;

/** A folder with a document in it, and a document beside the folder, each with a file of its own. */
const IN_PART: ItemSpec[] = [
  { id: 'PART', title: 'Part', type: 'Folder', children: [FILED[0]!] },
  FILED[1]!,
];

/** A project of those documents whose compile panel showed this group last, with its compile. */
const keeping = (group: NonNullable<Content['group']>) =>
  committed(IN_PART, {
    filed: true,
    fixture: {
      compile: ({ projectSettings }) => void (projectSettings.content!.group = group),
    },
  });

describe('project uncompile after a compile of the group that the project keeps', () => {
  it('compares with that group, brings an edit back, and names no other document', async () => {
    const { dir, output } = await keeping({ type: 'BinderItem', id: 'PART' });
    expect(fs.readdirSync(output)).toEqual(['a.md']);
    const line = ['project', 'uncompile', dir, '-o', output];
    const report = (await parsed(scrivTools(...line, '--dry-run', '--json'))).report;
    expect(report).toMatchObject({ changes: [], gone: [] });
    edit(path.join(output, 'a.md'), 'First words', 'Other words');
    const { stdout, stderr, exit } = await scrivTools(...line, '--quiet');
    expect(stdout).toBe(
      `${path.join(output, 'a.md')}: a change to the text of "Alpha" [A] maps back to its item.\n`,
    );
    expect(stderr).toContain('The project keeps "Part" as its compile group');
    expect(exit).toBe(EXIT.done);
    expect((await scrivTools('item', 'read', dir, 'id:A')).stdout).toContain('Other words');
  });

  it('compares with the whole Draft folder with --group draft', async () => {
    const { dir, output } = await keeping({ type: 'BinderItem', id: 'PART' });
    const line = ['project', 'uncompile', dir, '-o', output, '--group', 'draft', '--dry-run'];
    const { stdout, exit } = await scrivTools(...line);
    expect(stdout).toContain('b.md');
    expect(exit).toBe(EXIT.difference);
  });

  it('stops on the items selected in the binder, which can change after the compile', async () => {
    const { dir, output } = await committed();
    const line = ['project', 'uncompile', dir, '-o', output, '--group', 'selection'];
    fs.writeFileSync(
      path.join(dir, 'Settings', 'ui-common.xml'),
      '<UIStates><Binder Show="Yes"><Selection><ItemID>A</ItemID></Selection></Binder></UIStates>',
    );
    await stage(path.dirname(dir), 'Notes.scriv/Settings/ui-common.xml');
    await commitFiles(path.dirname(dir), {}, 'The selection');
    const { stderr, exit } = await scrivTools(...line);
    expect(stderr).toContain('nothing says which documents the files came from');
    expect(exit).toBe(EXIT.usage);
  });
});

describe('project uncompile', () => {
  it('prints where a change maps, makes it, and snapshots the item first', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toEqual({
      stdout: `${output}: a change to the text of "Beta" [B] maps back to its item.\n`,
      stderr: '',
      exit: EXIT.done,
    });
    const read = await scrivTools('item', 'read', dir, 'id:B', '--quiet-placeholders');
    expect(read.stdout).toContain('Bee sentences');
    const snapshots = await scrivTools('snapshot', 'list', dir, 'id:B', '--json');
    expect(JSON.parse(snapshots.stdout)).toEqual([
      expect.objectContaining({ title: UNCOMPILE_SNAPSHOT }),
    ]);
  });

  it('stops at a file that is not in UTF-8, with the reason, and saves nothing', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Café words');
    fs.writeFileSync(output, Buffer.from(fs.readFileSync(output, 'utf8'), 'latin1'));
    const ran = scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(await refused(ran)).toContain(
      `The command can't read ${output}, since it is not in UTF-8. Save the file in UTF-8, then run the command again.`,
    );
    const read = await scrivTools('item', 'read', dir, 'id:B', '--quiet-placeholders');
    expect(read.stdout).toContain('Bee words');
  });

  it('takes one snapshot when it runs twice, since the second run overwrites no text', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    const once = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    const twice = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect([once.exit, twice.exit]).toEqual([EXIT.done, EXIT.done]);
    const snapshots = await scrivTools('snapshot', 'list', dir, 'id:B', '--json');
    expect(JSON.parse(snapshots.stdout)).toEqual([
      expect.objectContaining({ title: UNCOMPILE_SNAPSHOT }),
    ]);
  });

  it('with --dry-run, prints the report, writes nothing, and exits with a difference', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.exit).toBe(EXIT.difference);
    expect(ran.stdout).toBe(
      `${output}: a change to the text of "Beta" [B] maps back to its item.\n`,
    );
    const read = await scrivTools('item', 'read', dir, 'id:B', '--quiet-placeholders');
    expect(read.stdout).toContain('Bee words');
  });

  it('with --dry-run, exits with 0 when the files are as the compile at the last commit', async () => {
    const { dir, output } = await committed();
    expect(await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run')).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('exits with 0 for lines that are only wrapped again, in the words of the dry run', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { format: spaced } });
    edit(output, 'Bee words', 'Bee\nwords');
    const said = `${output}: The compile joins 1 wrapped line to the line before, the first on line 8.\n`;
    const dry = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(dry).toMatchObject({ stdout: said, exit: EXIT.done });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran).toMatchObject({ exit: EXIT.done });
    expect(ran.stdout + ran.stderr).toContain(said);
  });

  it('with --json, prints the report with the files of the save', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    const dry = await parsed(
      scrivTools('project', 'uncompile', dir, '-o', output, '--json', '--dry-run'),
    );
    const json = await parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--json'));
    expect(json.report).toEqual({
      changes: [{ file: output, part: 'text', item: 'B', maps: 'item' }],
      conflicts: [],
      moved: [],
      newFiles: [],
      gone: [],
      trashed: [],
    });
    expect(json.dryRun).toBe(false);
    expect(json.written).toEqual(expect.arrayContaining([expect.stringContaining('content.rtf')]));
    expect(dry).toEqual({ dryRun: true, report: json.report });
  });

  it("exits with a conflict where the project changed the same words, and keeps the project's", async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    const content = path.join(dir, 'Files', 'Data', 'B', 'content.rtf');
    const rtf = fs.readFileSync(content, 'latin1');
    fs.writeFileSync(content, rtf.replace('Bee words', 'Bee lines'), 'latin1');
    const dry = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(dry.exit).toBe(EXIT.conflict);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.conflict);
    expect(ran.stdout).toContain(
      `"Beta" [B]: the project changed its text too, so the project's words stay there.`,
    );
    const snapshots = await scrivTools('snapshot', 'list', dir, 'id:B', '--json');
    expect(JSON.parse(snapshots.stdout)).toEqual([]);
  });

  it('exits with a failure where a change cannot map back, and still makes the others', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    edit(output, '::: {file=""}\n\nFirst', '::: {file="x"}\n\nFirst');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain('It cannot map back:');
    const read = await scrivTools('item', 'read', dir, 'id:B', '--quiet-placeholders');
    expect(read.stdout).toContain('Bee sentences');
  });

  it('prints a change to a footnote and to the metadata, and makes both', async () => {
    const { dir, output } = await committed(
      [{ ...ITEMS[0]!, text: `First${footnote('a note')} words` }, ITEMS[1]!],
      { fixture: { compile: withNotesAndLang } },
    );
    edit(output, '[^cf1]: a note', '[^cf1]: a longer note');
    edit(output, 'lang: en-GB', 'lang: fr');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stdout).toContain(
      `${output}: a change to the metadata "lang" maps back to the Metadata tab.\n`,
    );
    expect(ran.stdout).toContain(
      `${output}: a change to the footnote of "Alpha" [A] maps back to its item.\n`,
    );
    expect((await scrivTools('item', 'read', dir, 'id:A')).stdout).toContain(
      '[^cf1]: a longer note',
    );
    const again = await scrivTools('project', 'compile', dir, '-o', '-', '--quiet-placeholders');
    expect(again.stdout).toContain('lang: fr');
  });

  it('prints why a change to the metadata and to a separator cannot map back, in words and with --json', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { format: ruled } });
    edit(output, 'title: Fixture', 'title: Other');
    edit(output, '\n§\n', '\n%\n');
    const words = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    const { report } = await parsed(
      scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run', '--json'),
    );
    expect(words.stdout).toContain('whose placeholder writes this text.');
    expect(words.stdout).toContain("change the format's Separators pane (L&L manual 24.4.2");
    expect(report).toMatchObject({
      changes: expect.arrayContaining([
        {
          file: output,
          part: 'metadata',
          key: 'title',
          maps: 'none',
          reasons: [expect.stringContaining('The value of "Title" is "<$projecttitle>"')],
        },
        {
          file: output,
          part: 'layout',
          maps: 'none',
          reasons: [expect.stringContaining('The format writes this separator')],
        },
      ]),
    });
  });

  it('makes a change in a file with Windows line ends, and no other', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { compile: withNotesAndLang } });
    edit(output, 'lang: en-GB', 'lang: fr');
    fs.writeFileSync(output, fs.readFileSync(output, 'utf8').replaceAll('\n', '\r\n'));
    const { report } = await parsed(
      scrivTools('project', 'uncompile', dir, '-o', output, '--json'),
    );
    expect(report).toMatchObject({
      changes: [{ file: output, part: 'metadata', key: 'lang', maps: 'metadata' }],
    });
  });

  it('prints why lines of the metadata and text above the sections cannot map back, in words and with --json', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { compile: withNotesAndLang } });
    edit(output, 'lang: en-GB', 'lang: en-GB\ntags:\n  - a');
    edit(output, '---\n', 'Words\n\n---\n');
    const dry = ['project', 'uncompile', dir, '-o', output, '--dry-run'] as const;
    const words = await scrivTools(...dry);
    const { report } = await parsed(scrivTools(...dry, '--json'));
    const reasons = [
      'The value has more lines than one',
      'This text stands above the first section',
    ];
    for (const reason of reasons) {
      expect(words.stdout).toContain(reason);
      expect(report).toMatchObject({
        changes: expect.arrayContaining([
          expect.objectContaining({ maps: 'none', reasons: [expect.stringContaining(reason)] }),
        ]),
      });
    }
  });

  it('prints that the file lost the metadata block, with its fences, in words and with --json', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { compile: withNotesAndLang } });
    const text = fs.readFileSync(output, 'utf8');
    fs.writeFileSync(output, text.replace(/^---\n([^]*?)\n---\n/, '$1\n'));
    const dry = ['project', 'uncompile', dir, '-o', output, '--dry-run'] as const;
    const words = await scrivTools(...dry);
    const { report } = await parsed(scrivTools(...dry, '--json'));
    const reason = 'The file no longer holds the metadata block';
    expect(words.stdout).toContain(reason);
    expect(report).toMatchObject({
      changes: [
        { maps: 'none', reasons: [expect.stringContaining(reason)] },
        { maps: 'none', reasons: [expect.stringContaining('above the first section')] },
      ],
    });
  });

  it("keeps the project's row of the metadata where the project changed it too, and says so", async () => {
    const { dir, output } = await committed(ITEMS, { fixture: { compile: withNotesAndLang } });
    edit(output, 'lang: en-GB', 'lang: fr');
    const settings = path.join(dir, 'Settings', 'compile.xml');
    const xml = fs.readFileSync(settings, 'utf8');
    expect(xml).toContain('en-GB');
    fs.writeFileSync(settings, xml.replace('en-GB', 'de'));
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.exit).toBe(EXIT.conflict);
    expect(ran.stdout).toContain(
      'The Metadata tab: the project changed "Lang" too, so the project\'s words stay there.\n',
    );
  });

  it('exits with a conflict where a change cannot map back too, with --dry-run or without', async () => {
    const { dir, output } = await committed();
    edit(output, 'Bee words', 'Bee sentences');
    edit(output, '::: {file=""}\n\nFirst', '::: {file="x"}\n\nFirst');
    const content = path.join(dir, 'Files', 'Data', 'B', 'content.rtf');
    const rtf = fs.readFileSync(content, 'latin1');
    fs.writeFileSync(content, rtf.replace('Bee words', 'Bee lines'), 'latin1');
    const dry = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(dry.stdout).toContain('It cannot map back:');
    expect(dry.exit).toBe(EXIT.conflict);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stdout).toContain('It cannot map back:');
    expect(ran.stdout).toContain(`"Beta" [B]: the project changed its text too`);
    expect(ran.exit).toBe(EXIT.conflict);
  });

  it('takes --fitting-style only as yes or no', async () => {
    const { dir, output } = await committed();
    expect(
      await told(run.command!, [
        'project',
        'uncompile',
        dir,
        '-o',
        output,
        '--fitting-style',
        'on',
      ]),
    ).toBe(
      '--fitting-style takes yes or no, not on. The nearest value is no.\n\n' +
        "  --fitting-style  For this run, whether text that a style fits, which writes no text of its own, comes back in that style, such as a list item in the project's list style. The default is yes.\n\n" +
        'Run scriv-tools project uncompile --help to see its arguments and options.\n',
    );
  });

  it('needs --output, as its schema says, and changes nothing', async () => {
    const { dir } = await committed();
    expect(await told(run.command!, ['project', 'uncompile', dir])).toBe(
      'scriv-tools project uncompile needs -o, --output.\n\n' +
        '  -o, --output  The compiled file to read back, or the folder of a compile to many files, as project compile -o names it.\n\n' +
        'Run scriv-tools project uncompile --help to see its arguments and options.\n',
    );
  });

  it('takes --suffix-files only as every or last', async () => {
    const { dir, output } = await committed();
    expect(
      await told(run.command!, [
        'project',
        'uncompile',
        dir,
        '-o',
        output,
        '--suffix-files',
        'first',
      ]),
    ).toBe(
      '--suffix-files takes every or last, not first.\n\n' +
        "  --suffix-files  Which files of a compile to many files end with the compile format's Document suffix, as for project compile. every is the default.\n\n" +
        'Run scriv-tools project uncompile --help to see its arguments and options.\n',
    );
  });

  it('takes which files end with the Document suffix from the order, unless the line says', async () => {
    const { dir, output } = await committed(FILED, {
      filed: true,
      fixture: {
        format: (format) =>
          void (format.pageLayout = { ...format.pageLayout, documentSuffix: 'END' }),
      },
    });
    await scrivTools('project', 'compile', dir, '-o', output, '--suffix-files', 'last');
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const asked: string[] = [];
    const order: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      suffixFiles: async (project) => {
        asked.push(project.dir);
        return 'last';
      },
    };
    const args = { project: dir, output, 'dry-run': true, fix: [], side: [] };
    expect(await runProjectUncompile(args, order)).toBe(EXIT.done);
    expect(asked).toEqual([dir]);
    const said = { ...args, 'suffix-files': 'every' as const };
    expect(await runProjectUncompile(said, order)).not.toBe(EXIT.done);
    expect(asked).toEqual([dir]);
  });

  it.each([
    ['yes', 'Bulleted'],
    ['no', undefined],
  ])(
    'brings a new list item back, with --fitting-style %s, in the style %s',
    async (fitting, style) => {
      const { dir, output } = await committed(LISTED, { fixture: { styles: LIST_STYLES } });
      edit(output, '* two', '* two\n* three');
      const ran = await scrivTools(
        'project',
        'uncompile',
        dir,
        '-o',
        output,
        '--fitting-style',
        fitting,
        '--quiet',
      );
      expect(ran.exit).toBe(EXIT.done);
      expect(await paragraphsOf(dir, 'A')).toContainEqual({ style, text: 'three' });
    },
  );

  it('finds an image outside the project for the compile at the last commit too', async () => {
    const image = path.join(scratchFolder('scriv-uncompile-image'), 'shot.png');
    fs.writeFileSync(image, 'bytes');
    vi.stubEnv('HOME', path.dirname(image));
    const items: ItemSpec[] = [
      { id: 'A', title: 'Alpha', text: `See \\{$SCRImageLink[]=${image}\\}` },
      { id: 'B', title: 'Beta', text: 'and <$img:~/shot.png>' },
    ];
    const { dir, output } = await committed(items);
    const compiled = fs.readFileSync(output, 'utf8');
    expect(compiled).toContain('See ![][shot]');
    expect(compiled).toContain('and ![shot.png](shot.png)');
    expect(await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run')).toMatchObject({
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('gives no warning of a missing image, which the compile gave', async () => {
    const items = [{ id: 'A', title: 'Alpha', text: '\\{$SCRImageLink[]=gone.png\\}' }];
    const { dir, output } = await committed(items);
    expect(fs.readFileSync(output, 'utf8')).toContain('MISSING_IMAGE:gone.png');
    expect(await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run')).toMatchObject({
      stderr: '',
      exit: EXIT.done,
    });
  });

  it('stops with a usage error on a project in no git repository', async () => {
    const dir = fixtureOnDisk({ items: ITEMS });
    const output = path.join(outsideRepo(scratchFolder('scriv-no-repo')), 'out.md');
    expect(await told(run.command!, ['project', 'uncompile', dir, '-o', output])).toContain(
      'is in no git repository, so it has no last commit. The command compares the files with the compile at the last commit. Put the project in a git repository with git init, commit it with git add and git commit, then run the command again.',
    );
  });

  it('stops where the git repository has no commit, and says how to make one', async () => {
    const folder = scratchFolder('scriv-no-commit');
    await initRepo(folder);
    const dir = onDisk(fixtureFiles({ items: ITEMS }, path.join(folder, 'Notes.scriv')));
    const ran = await scrivTools('project', 'uncompile', dir, '-o', path.join(folder, 'out.md'));
    expect(ran.exit).toBe(EXIT.notFound);
    expect(ran.stderr).toContain(
      `The git repository of ${dir} has no commit yet, so the project has no last commit. Commit the project with git add and git commit, then run the command again.`,
    );
  });

  it('brings back an edit beside curly quotes, a dash and an ellipsis, and keeps them', async () => {
    const { dir, output } = await committedBasic();
    edit(output, 'Second paragraph.', 'Second paragraph, edited.');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toEqual({
      stdout: `${output}: a change to the text of "Chapter One" [${CHAPTER_ONE}] maps back to its item.\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(await paragraphsOf(dir, CHAPTER_ONE)).toEqual([
      { text: 'It’s a “quoted” line — with two  spaces…' },
      { text: 'Second paragraph, edited.' },
    ]);
  });

  it("names a new heading's document by its title, once, with --dry-run and without", async () => {
    const { dir, output } = await committedBasic();
    edit(output, '### Section A ###', '### Mid Heading ###\n\nMid text.\n\n### Section A ###');
    const line = `${output}: a change to the text of "Chapter Two" [${CHAPTER_TWO}] makes the new document "Mid Heading".\n`;
    const dry = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(dry).toEqual({ stdout: line, stderr: expect.any(String), exit: EXIT.difference });
    const json = await parsed(
      scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run', '--json'),
    );
    expect(json.report).toMatchObject({
      changes: [{ part: 'text', item: CHAPTER_TWO, maps: 'document', title: 'Mid Heading' }],
    });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toEqual({ stdout: line, stderr: '', exit: EXIT.done });
  });

  it('takes a snapshot of each item that it changes, before it changes it, and of no other', async () => {
    const items: ItemSpec[] = [...ITEMS, { id: 'C', title: 'Gamma', text: 'Gee words' }];
    const { dir, output } = await committed(items);
    edit(output, 'First words', 'First sentences');
    edit(output, 'Gee words', 'Gee sentences');
    expect((await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet')).exit).toBe(
      EXIT.done,
    );
    const snapshotsOf = async (id: string) => {
      const listed: Snapshot[] = JSON.parse(
        (await scrivTools('snapshot', 'list', dir, `id:${id}`, '--json')).stdout,
      );
      return listed;
    };
    for (const id of ['A', 'C']) {
      const [snapshot, ...more] = await snapshotsOf(id);
      expect(more).toEqual([]);
      expect(snapshot!.title).toBe(UNCOMPILE_SNAPSHOT);
      // The snapshot holds the item's text from before the change.
      const rtf = await scrivTools('snapshot', 'read', dir, `id:${id}`, snapshot!.date);
      expect(rtf.stdout).toContain(id === 'A' ? 'First words' : 'Gee words');
    }
    expect(await snapshotsOf('B')).toEqual([]);
  });

  it('pairs moved files by the settings of the Source step', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    await stage(path.dirname(dir), '.');
    await commitFiles(path.dirname(dir), {}, 'The compiled files');
    fs.renameSync(path.join(output, 'a.md'), path.join(output, 'moved.md'));
    const line = [dir, '-o', output];
    const uncompile = () => parsed(streams(WORKING_TREE, [...line, '--dry-run', '--json']));
    const moved = {
      file: path.join(output, 'moved.md'),
      from: path.join(output, 'a.md'),
      items: [{ item: 'A', targetFile: 'moved.md' }],
    };
    const byIndex = await parsed(
      scrivTools('project', 'uncompile', ...line, '--dry-run', '--json'),
    );
    expect(byIndex.report).toMatchObject({
      moved: [],
      newFiles: [{ targetFile: 'moved.md' }],
    });
    const paired = await uncompile();
    expect(paired.report).toMatchObject({ moved: [moved], newFiles: [], gone: [] });
    expect(paired).not.toHaveProperty('warnings');

    const video = path.join(output, 'video.mov');
    fs.writeFileSync(video, 'frames');
    const lstat = disk.lstat.bind(disk);
    vi.spyOn(disk, 'lstat').mockImplementation(async (file) => {
      const stats = await lstat(file);
      return file === video ? Object.assign(stats, { size: MOST_BYTES + 1 }) : stats;
    });
    const unread = `${video} is 2 GiB or larger, so the command did not read it to find what moved.`;
    const named = await uncompile();
    expect(named).toEqual({ ...paired, warnings: [unread] });
    const uncompiled = (...options: string[]) => streams(WORKING_TREE, [...line, ...options]);
    const words = await uncompiled('--dry-run');
    expect([words.stderr, words.exit]).toEqual([`${unread}\n`, EXIT.difference]);
    const saved = await uncompiled('--quiet');
    expect(saved.stderr).toContain(unread);
    expect(saved.exit).toBe(EXIT.done);
  });

  describe('of files with the same bytes', () => {
    it('asks which file each one is, and does not ask again', async () => {
      const { dir, output, uncompile } = await twoMoved();
      atTerminal(true, '2', '1');
      const ran = await uncompile();
      expect(ran.stderr).toContain(`Is ${path.join(output, 'in/a.md')} one of them?`);
      expect(ran.exit).toBe(EXIT.done);
      expect(await targets(dir)).toEqual({ A: 'in/b.md', B: 'in/a.md' });
      atTerminal(true, '1', '2');
      const again = await uncompile();
      expect(again.stderr).not.toContain('one of them?');
      expect(again.exit).toBe(EXIT.done);
      expect(await targets(dir)).toEqual({ A: 'in/b.md', B: 'in/a.md' });
    });

    it.each([
      ['with no terminal', [], EXIT.failed],
      ['in a dry run', ['--dry-run'], EXIT.difference],
    ])('leaves them out %s, and keeps the items', async (_, options, exit) => {
      const { dir, output, uncompile } = await twoMoved();
      const ran = await uncompile(...options);
      const inside = (name: string) => path.join(output, name);
      expect(ran.stderr).toContain(
        `${inside('in/a.md')}: it can be ${inside('a.md')} or ${inside('b.md')}, moved. So the file stays out`,
      );
      expect(ran.exit).toBe(exit);
      expect(await targets(dir)).toEqual({ A: 'a.md', B: 'b.md' });
    });

    it('takes each one in as a new file on that answer, and keeps the items', async () => {
      const { dir, uncompile } = await twoMoved();
      atTerminal(true, '3', '3');
      await uncompile();
      expect(Object.values(await targets(dir)).toSorted()).toEqual([
        'a.md',
        'b.md',
        'in/a.md',
        'in/b.md',
      ]);
    });
  });

  it('names a new file that took the text of a section that went', async () => {
    const words = 'Seven quick foxes jump far.';
    const gone = { id: 'C', title: 'Gamma', text: words, custom: { targetfile: 'b.md' } };
    const fixture = { format: bare };
    const { dir, output } = await committed([...FILED, gone], { filed: true, fixture });
    edit(path.join(output, 'b.md'), `\n\n# Gamma\n\n${words}`, '');
    fs.writeFileSync(path.join(output, 'new.md'), `# New\n\n${words}\n`);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.stdout).toContain(`"${path.join(output, 'new.md')}" took text of it`);
  });

  it('makes a document of a heading after code in a fence that Markdown does not close', async () => {
    const text = `<$Scr_Ps::0>let x;${PARA}let y;<!$Scr_Ps::0>`;
    const code = { id: 'A', title: 'Alpha', text, styles: [STYLES.codeBlock] };
    const { dir, output } = await committed([code], { fixture: { format: openFence } });
    fs.appendFileSync(output, '\n\n# New\n\nNew words\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toMatchObject({ stderr: '', exit: EXIT.done });
    expect(await draftTitles(dir)).toEqual(['Alpha', 'New']);
  });

  it('takes a new file in last in the Draft folder, with its path as its TargetFile', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    const page = '::: {file="c.md"}\n\nGee words\n\n:::';
    fs.writeFileSync(path.join(output, 'c.md'), page);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toEqual({
      stdout: `${path.join(output, 'c.md')}: a new file. Its items come in last in the Draft folder, with the TargetFile c.md.\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta', 'c']);
    const again = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(again).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it('stops at a new file that is not in UTF-8, with the reason', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    const file = path.join(output, 'c.md');
    fs.writeFileSync(file, Buffer.from('\uFEFFSea words', 'utf16le'));
    const ran = scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(await refused(ran)).toContain(
      `The command can't read ${file}, since it is in UTF-16, not in UTF-8. Save the file in UTF-8, then run the command again.`,
    );
  });

  it('exits with a failure where a new file cannot come in, and changes nothing for it', async () => {
    const { dir, output } = await committed(FILED, { filed: true });
    const format = outsideFormat(dir);
    fs.writeFileSync(path.join(output, 'c.md'), '---\ntitle: C\n---\n\nGee words');
    const line = ['project', 'uncompile', dir, '-o', output, '--format', format, '--quiet'];
    const ran = await scrivTools(...line);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(`${path.join(output, 'c.md')} cannot come in: c.md:`);
    expect(ran.stderr).toContain('has no raw markup style');
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
  });

  it('takes the new file in after the steps that the line gives for a format outside the project', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    const format = outsideFormat(dir);
    const page = '# C\n\nGee  \nwords';
    fs.writeFileSync(path.join(output, 'c.md'), page);
    const line = ['project', 'uncompile', dir, '-o', output, '--format'];
    const first = await scrivTools(...line, format);
    expect(first.exit).toBe(EXIT.failed);
    expect(first.stderr).toContain(
      'Import it into the project with `scriv-tools format import`, and give it a name that no other format has with `--name`. Where the project sets the layouts of its section types, set them for that name too, with `scriv-tools format assign`. Commit the project. Then run this command again, and give `--format` that name.',
    );
    const imported = await scrivTools('format', 'import', dir, format, '--name', 'Mine');
    expect(imported.exit).toBe(EXIT.done);
    for (const pair of [
      ['Heading', 'Heading'],
      ['Section', 'Text Section'],
    ]) {
      const given = await scrivTools('format', 'assign', dir, ...pair, '--format', 'Mine');
      expect(given.exit).toBe(EXIT.done);
    }
    const top = path.dirname(dir);
    await stage(top, path.basename(dir));
    await commitFiles(top, {}, 'The format');
    const ran = await scrivTools(...line, 'Mine');
    expect(ran.stdout).not.toContain('a.md: a change');
    expect(ran).toMatchObject({
      stderr: expect.stringContaining('adds the style "Raw Markup" to the compile format "Mine"'),
      exit: EXIT.done,
    });
    const write = ['project', 'compile', dir, '-o', output, '--format', 'Mine'];
    await scrivTools(...write, '--quiet-placeholders');
    expect(fs.readFileSync(path.join(output, 'c.md'), 'utf8')).toBe(page);
  });

  it('names each picture of a new file that has no file, also in a dry run', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    fs.writeFileSync(path.join(output, 'there.png'), 'x');
    fs.writeFileSync(path.join(output, 'c.md'), '# C\n\n![a](none.png) ![b](there.png)\n');
    const line = ['project', 'uncompile', dir, '-o', output];
    const said =
      'c.md: No file can be read at "none.png", which a picture names. The Markdown of the picture comes in as it is. Put the file there, or change the address in the item.';
    for (const option of ['--dry-run', '--quiet']) {
      const { stderr } = await scrivTools(...line, option);
      expect(stderr).toContain(said);
      expect(stderr).not.toContain('there.png');
    }
    await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
    expect(fs.readFileSync(path.join(output, 'c.md'), 'utf8')).toContain('![a](none.png)');
  });

  it.each([
    ['front matter', '---\ntitle: C\n---\n\n# C\n\nGee words'],
    ['a hard line break', '# C\n\nGee  \nwords'],
    ['the comment of an item', '# C\n\n<!-- item B -->'],
    ['the comment of an item with its seal', '# C\n\n<!-- item B 0a1b -->'],
  ])('takes in a new file with %s, and names the style that the format gets', async (_, page) => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    fs.writeFileSync(path.join(output, 'c.md'), page);
    const line = ['project', 'uncompile', dir, '-o', output];
    const adds = 'The ingest adds the style "Raw Markup" to the compile format "Fixture Format"';
    expect((await scrivTools(...line, '--dry-run')).stderr).toContain(adds);
    const ran = await scrivTools(...line);
    expect(ran.stderr).toContain(adds);
    expect(ran.exit).toBe(EXIT.done);
    await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
    expect(fs.readFileSync(path.join(output, 'c.md'), 'utf8')).toBe(page);
  });

  it.each([
    ['a line break in its words', '[one\\\ntwo](b.md "Tip")', 'one\ntwo'],
    ['an image in place of words', '[![A moon](moon.png)](b.md "Tip")', 'A moon'],
    ['a footnote in its words', '[one[^1]](b.md "Tip")\n\n[^1]: A note.', 'one'],
  ])('names the link of a new file that has a title, with %s', async (_what, link, text) => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    fs.writeFileSync(path.join(output, 'c.md'), `# C\n\n${link}\n`);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(reasonText({ reason: 'link-title', text, title: 'Tip' }));
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
  });

  it("gives the compile format a new file's language style, and saves the format", async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: fenced } });
    fs.writeFileSync(path.join(output, 'c.md'), '::: {file="c.md"}\n\n```ts\nlet x;\n```\n\n:::');
    const json = await parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--json'));
    expect(json.written).toEqual(
      expect.arrayContaining([expect.stringContaining('Fixture-Format.scrformat')]),
    );
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta', 'c']);
    const styles = await scrivTools('format', 'show', dir);
    expect(styles.stdout).toContain('Code Block ts');
  });

  describe('with another format that takes no language', () => {
    const passed =
      'The compile format "Other" writes no fence on a line of its own before its "Code Block" for a language to follow. So it has no "Code Block ts", and code in that style compiles with no fence.';
    const page = '```ts\nlet x;\n```';

    it('takes a new file in with its language, and warns of the format', async () => {
      const { dir, output } = await committedBeside(fenced);
      fs.writeFileSync(path.join(output, 'c.md'), `::: {file="c.md"}\n\n${page}\n\n:::`);
      const json = await parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--json'));
      expect(json.warnings).toEqual([passed]);
      const styles = await scrivTools('format', 'show', dir);
      expect(styles.stdout).toContain('Code Block ts');
    });

    it('takes code into an item with its language, and warns of the format', async () => {
      const { dir, output } = await committedBeside(fenced);
      edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
      const uncompile = ['project', 'uncompile', dir, '-o', output, '--json'];
      const trial = await parsed(scrivTools(...uncompile, '--dry-run'));
      expect(trial.warnings).toEqual([passed]);
      const json = await parsed(scrivTools(...uncompile));
      expect(json.warnings).toEqual([passed]);
      expect(await paragraphsOf(dir, 'A')).toContainEqual({
        style: 'Code Block ts',
        text: 'let x;',
      });
      expect((await scrivTools('format', 'show', dir)).stdout).toContain('Code Block ts');
      expect((await scrivTools('format', 'show', dir, 'Other')).stdout).not.toContain('Block ts');
      await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
      expect(fs.readFileSync(path.join(output, 'a.md'), 'utf8')).toContain(page);
    });

    it('says on stderr which format it passes over, in a dry run too', async () => {
      const { dir, output } = await committedBeside(fenced);
      edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
      for (const more of [['--dry-run'], []]) {
        const ran = await scrivTools('project', 'uncompile', dir, '-o', output, ...more);
        expect(ran.exit).toBe(more.length > 0 ? EXIT.difference : EXIT.done);
        expect(ran.stderr).toContain(passed);
      }
    });

    it('says it once where a new file and an item take the language', async () => {
      const { dir, output } = await committedBeside(fenced);
      edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
      fs.writeFileSync(path.join(output, 'c.md'), `::: {file="c.md"}\n\n${page}\n\n:::`);
      const uncompile = ['project', 'uncompile', dir, '-o', output, '--json'];
      expect((await parsed(scrivTools(...uncompile, '--dry-run'))).warnings).toEqual([passed]);
      expect((await parsed(scrivTools(...uncompile))).warnings).toEqual([passed]);
    });
  });

  describe('code in a new language in an item that is there', () => {
    const page = '```ts\nlet x;\n```';

    it('gives each format that can take it the style of the language', async () => {
      const { dir, output } = await committedBeside(fenced, () => {});
      edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
      const json = await parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--json'));
      expect(json.warnings).toEqual([]);
      for (const name of [[], ['Other']]) {
        expect((await scrivTools('format', 'show', dir, ...name)).stdout).toContain(
          'Code Block ts',
        );
      }
    });

    it.each([
      [
        'that writes no fence',
        fencedWith('', ''),
        'writes no fence on a line of its own before its "Code Block" for a language to follow: take the language off the fence to import its code without it.',
      ],
      [
        'with no style for code',
        ((format) => {
          format.styles = format.styles!.filter(({ name }) => name !== 'Code Block');
          delete format.mmd!.codeBlockStyleId;
        }) satisfies FixtureOptions['format'],
        'has no "Code Block" style, so it writes no fence for a language to follow: take the language off the fence to import its code without it.',
      ],
    ])('stops for its own format %s, and says what to do', async (_what, format, why) => {
      for (const styled of [false, true]) {
        const { dir, output } = await committed(FILED, {
          filed: true,
          fixture: {
            format,
            ...(styled
              ? { styles: [{ name: 'Code Block ts', id: 'P-TS', type: 'Para+Char', next: 'P-TS' }] }
              : {}),
          },
        });
        edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
        const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
        expect(ran.exit).toBe(EXIT.failed);
        expect(ran.stdout).toContain(why);
      }
    });
  });

  it("gives each format the style of a new language in an item's notes", async () => {
    const items = [{ ...ITEMS[0]!, notes: 'An aside' }];
    const { dir, output } = await committed(items, { fixture: { format: withNotes } });
    edit(output, 'An aside', 'An aside\n\n```ts\nlet x;\n```');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.stdout).toContain('maps back to its item.');
    expect((await scrivTools('format', 'show', dir)).stdout).toContain('Code Block ts');
    const compiled = await scrivTools('project', 'compile', dir, '--quiet-placeholders');
    expect(compiled.stdout).toContain('An aside\n\n```ts\nlet x;\n```');
  });

  describe('with another format whose file is damaged', () => {
    const page = '```ts\nlet x;\n```';

    it('takes code in, leaves the file as it is, and warns of it', async () => {
      const { dir, output } = await committedBeside(fenced, () => {}, true);
      const file = path.join(dir, OTHER_FORMAT);
      const before = fs.readFileSync(file);
      edit(path.join(output, 'a.md'), 'First words', `First words\n\n${page}`);
      const json = await parsed(scrivTools('project', 'uncompile', dir, '-o', output, '--json'));
      expect(json.warnings).toEqual([
        expect.stringMatching(
          /Other\.scrformat is not well-formed XML, .* So it takes no "Code Block ts" style\.$/s,
        ),
      ]);
      expect(fs.readFileSync(file)).toEqual(before);
    });
  });

  describe.each([
    ['an empty title', ''],
    ['a title of spaces alone', '  '],
  ])('of an item with %s', (_what, title) => {
    const items = [{ id: 'A', title, text: `Head${PARA}First words` }];

    it('names the item as the binder shows it, and writes no title into the binder', async () => {
      for (const format of [
        bare,
        ((held) => {
          bare(held);
          layouts(held).textSection.titles = {};
          held.formattingOptions = {
            notesBeforeText: true,
            includeSubtitles: false,
            placeholderTitles: true,
          };
        }) satisfies FixtureOptions['format'],
      ]) {
        const { dir, output } = await committed(items, { fixture: { format } });
        edit(output, 'First words', 'First things');
        const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
        expect(ran.stdout).toContain('of "Head" [A] maps back to its item.');
        const { binder } = await openProject(dir);
        expect(flatten(binder).find(({ id }) => id === 'A')!.title).toBe(title);
      }
    });
  });

  describe('a paragraph that may have moved with one word changed', () => {
    const was = 'See the long list below.';
    const now = 'See the short list below.';
    const asks = (output: string) =>
      `${output}: the paragraph "${was}" went from one place, and "${now}" came at another. The change at one of the two places cannot map back. Is this one paragraph that moved?\n  1. No, they are two changes. Make the one that maps back.\n  2. Yes, it is one move. Change neither place.\n[1-2] `;
    const left = `"${was}" and "${now}" share words, so they may be one paragraph that moved.`;

    /**
     * The project committed, and its file with Alpha's paragraph made HTML, which can't map back,
     * a paragraph like it new in Beta, and a change to Gamma that maps back.
     */
    async function unsure() {
      const items = [
        { id: 'A', title: 'Alpha', text: was },
        { id: 'B', title: 'Beta', text: 'Bee words' },
        { id: 'C', title: 'Gamma', text: 'Gee words' },
      ];
      const made = await committed(items, { fixture: { format: bare } });
      edit(made.output, was, '<div>html</div>');
      edit(made.output, 'Bee words', `Bee words\n\n${now}`);
      edit(made.output, 'Gee words', 'Gee sentences');
      return made;
    }

    it('asks in a terminal, and makes the change that maps back where they are two changes', async () => {
      const { dir, output } = await unsure();
      atTerminal(true, 'x', '1');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
      expect(ran.stderr).toContain(asks(output));
      expect(ran.exit).toBe(EXIT.failed);
      expect(ran.stdout).not.toContain(left);
      const text = await compiledNow(dir);
      expect(text).toContain(was);
      expect(text).toContain(`Bee words\n\n${now}`);
      expect(text).toContain('Gee sentences');
    });

    it.each([
      ['on the answer that it is one move', true, ['2'], []],
      ['on an empty answer', true, [''], []],
      ['on Ctrl+D', true, [], []],
      ['with --no-input, with no question', true, ['1'], ['--no-input']],
      ['with no terminal, with no question', false, ['1'], []],
    ])('changes neither place %s, and saves the other changes', async (_, tty, lines, more) => {
      const { dir, output } = await unsure();
      atTerminal(tty, ...lines);
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet', ...more);
      expect(ran.stderr.includes(asks(output))).toBe(tty && more.length === 0);
      expect(ran.exit).toBe(EXIT.failed);
      expect(ran.stdout).toContain(left);
      const text = await compiledNow(dir);
      expect(text).toContain(was);
      expect(text).not.toContain(now);
      expect(text).toContain('Gee sentences');
    });

    it('stops on Ctrl+C, and saves nothing', async () => {
      const { dir, output } = await unsure();
      const before = await compiledNow(dir);
      typed(true).write('\u0003');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
      expect(ran.stderr).toContain(asks(output));
      expect(ran.stderr).toContain('Nothing changed, because Ctrl+C stopped the command');
      expect(ran.exit).toBe(EXIT.failed);
      expect(await compiledNow(dir)).toBe(before);
    });

    it('asks nothing with --dry-run, and reports that neither place changes', async () => {
      const { dir, output } = await unsure();
      atTerminal(true, '1');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
      expect(ran.stderr).not.toContain(asks(output));
      expect(ran.stdout).toContain(left);
      expect(ran.exit).toBe(EXIT.difference);
    });

    it('keeps the answer that a pair is one move, where another pair is two changes', async () => {
      const made = await committed(
        [
          { id: 'A', title: 'Alpha', text: `${was}${PARA}${PARA}Read the first long chapter` },
          { id: 'B', title: 'Beta', text: 'Bee words' },
          { id: 'C', title: 'Gamma', text: 'Gee words' },
        ],
        { fixture: { format: bare } },
      );
      edit(made.output, `${was}\n\nRead the first long chapter`, '<div>html</div>');
      edit(made.output, 'Bee words', `Bee words\n\n${now}`);
      edit(made.output, 'Gee words', 'Gee words\n\nRead the first short chapter');
      typed(true).write('2\n1\n');
      const ran = await scrivTools('project', 'uncompile', made.dir, '-o', made.output, '--quiet');
      expect(ran.stderr.split('Is this one paragraph that moved?')).toHaveLength(3);
      expect(ran.stdout).toContain(left);
      const text = await compiledNow(made.dir);
      expect(text).not.toContain(now);
      expect(text).toContain('Gee words\n\nRead the first short chapter');
    });

    it('asks once for each pair, and again only for a pair that an answer brings', async () => {
      const made = await committed(
        [
          { id: 'A', title: 'Alpha', text: was },
          { id: 'B', title: 'Beta', text: 'Bee words' },
          { id: 'C', title: 'Gamma', text: 'Read the first long chapter' },
        ],
        { fixture: { format: bare } },
      );
      edit(made.output, was, '<div>html</div>');
      edit(made.output, 'Bee words', `Bee words\n\n${now}\n\nRead the first short chapter`);
      edit(made.output, 'Read the first long chapter', '<div>more</div>');
      typed(true).write('1\n2\n');
      const ran = await scrivTools('project', 'uncompile', made.dir, '-o', made.output, '--quiet');
      expect(ran.stderr.split('Is this one paragraph that moved?')).toHaveLength(3);
      expect(await compiledNow(made.dir)).not.toContain(now);
    });
  });

  describe('a heading changed in place with its text', () => {
    const trash: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
    const fixture: Partial<FixtureOptions> = { format: bare, topLevel: [trash] };

    /** The project committed, and its file with B's heading and text changed. */
    async function tied() {
      const tie = await committed(ITEMS, { fixture });
      edit(tie.output, '# Beta\n\nBee words', '# Bravo\n\nBravo words');
      return tie;
    }

    it.each([
      ['1, the rename', '1', []],
      ['2, the new document', '2', ['Beta']],
    ])('asks in a terminal which fix, and makes fix %s', async (_, answer, trashed) => {
      const { dir, output } = await tied();
      atTerminal(true, 'x', answer);
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
      expect(ran.exit).toBe(EXIT.done);
      expect(ran.stderr).toContain(question(output));
      expect(await draftTitles(dir)).toEqual(['Alpha', 'Bravo']);
      expect(await trashTitles(dir)).toEqual(trashed);
      const again = await scrivTools('project', 'compile', dir, '--quiet-placeholders');
      expect(again.stdout).toBe(fs.readFileSync(output, 'utf8'));
    });

    it('reports the rename as changes of the item, with --json', async () => {
      const { dir, output } = await tied();
      atTerminal(true, '1');
      const { report } = await parsed(
        scrivTools('project', 'uncompile', dir, '-o', output, '--quiet', '--json'),
      );
      expect(report).toMatchObject({
        changes: [
          { file: output, part: 'title', item: 'B', maps: 'item' },
          { file: output, part: 'text', item: 'B', maps: 'item' },
        ],
        trashed: [],
      });
    });

    it('reports the replace as the new document, and the item as moved to the Trash, with --json and in words', async () => {
      const { dir, output } = await tied();
      atTerminal(true, '2');
      const { report } = await parsed(
        scrivTools('project', 'uncompile', dir, '-o', output, '--quiet', '--json'),
      );
      expect(report).toMatchObject({
        changes: [{ file: output, part: 'title', maps: 'document', title: 'Bravo' }],
        trashed: [{ item: 'B', title: 'Bravo' }],
      });
      expect(report).not.toHaveProperty(['changes', 0, 'item']);
      const words = await tied();
      atTerminal(true, '2');
      const ran = await scrivTools(
        'project',
        'uncompile',
        words.dir,
        '-o',
        words.output,
        '--quiet',
      );
      expect(ran.stdout).toBe(
        `${words.output}: a change to the title makes the new document "Bravo".\n"Beta" [B]: moves to the Trash, and the new document "Bravo" takes its place.\n`,
      );
    });

    it('says in its help what --no-input does with a tie', async () => {
      const help = await scrivTools('project', 'uncompile', '--help');
      expect(help.stdout.replaceAll(/\s+/g, ' ')).toContain(
        'Ask nothing, also in a terminal. Where a file went and its pages would move to the Trash, the command then changes nothing and exits with 1, unless --yes agrees. Each change that the command asks about stays out of the project, unless --fix names its fix, and the command exits with 1. Such a change comes with the ID of each of its fixes. The command asks about a setting that keeps a change out, a section that went whole, a text that several styles fit, a heading that changed in place with its text, a paragraph that may have moved, a file with the same bytes as another that may have moved, words that a tool after the compile changed too, a link that can go to more than one item, a comment whose words can be at more than one place, or a new heading whose place or title case the compile loses. Where the compile converts no links, two kinds of link of the project keep no other edit out, and the command names each. One that a file has as plain words beside a link of its own stays in the project. One whose words can be at more than one place goes out of it.',
      );
      expect(help.stdout).not.toContain('names the option to give');
    });

    it.each([
      ['with --no-input in a terminal', ['--no-input'], true],
      ['with no terminal', [], false],
      ['with --dry-run', ['--dry-run'], true],
    ])('asks nothing %s, and leaves the tie', async (_, more, tty) => {
      const { dir, output } = await tied();
      atTerminal(tty, '1');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet', ...more);
      expect(ran.stderr).not.toContain('Which fix?');
      expect(ran.exit).toBe(more.includes('--dry-run') ? EXIT.difference : EXIT.failed);
      expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
    });

    it('stops on Ctrl+C, and saves nothing', async () => {
      const { dir, output } = await tied();
      edit(output, 'First words', 'Other words');
      const before = (await scrivTools('project', 'compile', dir)).stdout;
      typed(true).write('\u0003');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
      expect(ran.exit).toBe(EXIT.failed);
      expect(ran.stderr).toContain(
        'Nothing changed, because Ctrl+C stopped the command at its question.',
      );
      expect(ran.stdout).toBe('');
      expect((await scrivTools('project', 'compile', dir)).stdout).toBe(before);
    });

    it('makes the fix of one tie, and leaves the other', async () => {
      const { dir, output } = await tied();
      edit(output, '# Alpha\n\nFirst words', '# Able\n\nSome words');
      typed(true).write('3\n1\n');
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
      expect(ran.exit).toBe(EXIT.failed);
      expect(await draftTitles(dir)).toEqual(['Alpha', 'Bravo']);
    });

    it('makes the fix of a tie beside a new file that cannot come in', async () => {
      const { dir, output } = await committed(FILED, { filed: true, fixture });
      edit(path.join(output, 'b.md'), '# Beta\n\nBee words', '# Bravo\n\nBravo words');
      const format = outsideFormat(dir);
      fs.writeFileSync(path.join(output, 'c.md'), '---\ntitle: C\n---\n\nGee words');
      atTerminal(true, '1');
      const line = ['project', 'uncompile', dir, '-o', output, '--format', format, '--quiet'];
      const ran = await scrivTools(...line);
      expect(ran.stderr).toContain(`${path.join(output, 'c.md')} cannot come in: c.md:`);
      expect(await draftTitles(dir)).toEqual(['Alpha', 'Bravo']);
    });

    it('leaves the tie on the last option, and on Ctrl+D', async () => {
      for (const lines of [['3'], []]) {
        const { dir, output } = await tied();
        atTerminal(true, ...lines);
        const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
        expect(ran.exit).toBe(EXIT.failed);
        expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
      }
    });
  });

  it("moves a gone file's items to the Trash", async () => {
    const trash: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
    const { dir, output } = await committed(FILED, { filed: true, fixture: { topLevel: [trash] } });
    fs.rmSync(path.join(output, 'b.md'));
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet', '--yes');
    expect(ran).toEqual({
      stdout: `${path.join(output, 'b.md')}: the file went. Its items move to the Trash: "Beta" [B].\n`,
      stderr: '',
      exit: EXIT.done,
    });
    expect(await draftTitles(dir)).toEqual(['Alpha']);
  });

  it('asks before the pages of a file that went move to the Trash', async () => {
    const trash: ItemSpec = { id: 'TRASH', title: 'Trash', type: 'TrashFolder' };
    const { dir, output } = await committed(FILED, { filed: true, fixture: { topLevel: [trash] } });
    fs.rmSync(path.join(output, 'b.md'));
    const line = ['project', 'uncompile', dir, '-o', output, '--quiet'];
    const went = 'The compiled files of these pages went: "Beta" [B].';
    for (const more of [[], ['--no-input']]) {
      const ran = await scrivTools(...line, ...more);
      expect(ran).toMatchObject({ stdout: '', exit: EXIT.failed });
      expect(ran.stderr).toContain(`${went} The command moves the pages to the Trash. Nothing`);
      expect(ran.stderr).toContain('run the command again with --yes.');
    }
    atTerminal(true, 'n');
    const no = await scrivTools(...line);
    expect(no.exit).toBe(EXIT.failed);
    expect(no.stderr).toContain(`${went} Move the pages to the Trash? [y/N]`);
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
    atTerminal(true, 'y');
    expect((await scrivTools(...line)).exit).toBe(EXIT.done);
    expect(await draftTitles(dir)).toEqual(['Alpha']);
  });

  it.each([
    ['the one page', FILED.slice(0, 1), (name: string) => `more-${name}`],
    ['every page into a folder', FILED, (name: string) => path.join('new', name)],
  ])(
    'offers the new path of each file, with no git add, after a rename of %s',
    async (_, items, to) => {
      const { dir, output } = await committed(items, { filed: true, fixture: { format: bare } });
      const names = fs.readdirSync(output);
      for (const name of names) {
        fs.mkdirSync(path.dirname(path.join(output, to(name))), { recursive: true });
        fs.renameSync(path.join(output, name), path.join(output, to(name)));
      }
      const line = ['project', 'uncompile', dir, '-o', output];
      const asks = await scrivTools(...line, '--dry-run');
      expect(asks.stdout).not.toContain('Trash');
      const fixes = [
        ...asks.stdout.matchAll(/--fix (\w+): Set the TargetFile of the file's items to "(.+)"/g),
      ];
      expect(new Set(fixes.map(([, , value]) => value))).toEqual(new Set(names.map(to)));
      const taken = await scrivTools(...line, '--fix', fixes.map(([, id]) => id).join(','));
      expect(taken).toMatchObject({ stderr: '', exit: EXIT.done });
      expect(await scrivTools(...line, '--dry-run')).toEqual({
        stdout: '',
        stderr: '',
        exit: EXIT.done,
      });
    },
  );

  it('knows the file of a page that a compile wrote to a new TargetFile since the commit', async () => {
    const { dir, output } = await committed(FILED.slice(0, 1), { filed: true });
    fs.rmSync(path.join(output, 'a.md'));
    const set = ['item', 'set', dir, 'id:A', '--field', 'targetfile', '--value', 'z.md'];
    expect((await scrivTools(...set, '--title', 'Wholly new name')).exit).toBe(EXIT.done);
    fs.writeFileSync(path.join(output, 'z.md'), 'Nothing here is as it was.\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--dry-run');
    expect(ran.exit).not.toBe(EXIT.usage);
    expect(ran.stdout).not.toContain('Trash');
  });

  it.each([
    ['is not there', (output: string) => output, 'is not there, so nothing changed.'],
    [
      'has a file in its place',
      (output: string) => fs.writeFileSync(output, '# Alpha\n'),
      'is not there, so nothing changed.',
    ],
    [
      'is empty',
      (output: string) => fs.mkdirSync(output),
      'holds none of the files that the project compiled to',
    ],
    [
      'has an unrelated file',
      (output: string) => {
        fs.mkdirSync(output);
        fs.writeFileSync(path.join(output, 'other.md'), '# Other\n\nOther words\n');
      },
      'holds none of the files that the project compiled to',
    ],
  ])('stops, also with --yes, where the folder %s', async (_, make, says) => {
    const { dir, output } = await committed(FILED, { filed: true });
    fs.rmSync(output, { recursive: true });
    make(output);
    for (const option of ['--yes', '--dry-run']) {
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, option);
      expect(ran).toMatchObject({ stdout: '', exit: EXIT.usage });
      expect(ran.stderr).toContain(output);
      expect(ran.stderr).toContain(says);
    }
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
  });

  it.each([['--quiet'], ['--dry-run']])(
    'with %s, keeps a paragraph that moved to a new file that cannot come in',
    async (option) => {
      const words = 'Seven quick foxes jump far.';
      const items = [{ ...FILED[0]!, text: `First words${PARA}${PARA}${words}` }, FILED[1]!];
      const { dir, output } = await committed(items, { filed: true, fixture: { format: bare } });
      const before = (await scrivTools('item', 'read', dir, 'id:A', '--quiet-placeholders')).stdout;
      edit(path.join(output, 'a.md'), `\n\n${words}`, '');
      const note = 'One word[^1]\n\n[^1]: A **bold** note.';
      fs.writeFileSync(path.join(output, 'new.md'), `# New\n\n${words}\n\n${note}\n`);
      const line = ['project', 'uncompile', dir, '-o', output, '--format', outsideFormat(dir)];
      const ran = await scrivTools(...line, option);
      expect(ran.stdout).toContain(
        `a.md: a change to the text of "Alpha" [A]. It cannot map back: ${reasonText({ reason: 'words-half' })}`,
      );
      expect(ran.exit).toBe(option === '--dry-run' ? EXIT.difference : EXIT.failed);
      const after = (await scrivTools('item', 'read', dir, 'id:A', '--quiet-placeholders')).stdout;
      expect(after).toBe(before);
      expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
    },
  );

  it('keeps a paragraph that went from an item whose rename the person leaves', async () => {
    const words = 'Seven quick foxes jump far.';
    const items = [{ ...FILED[0]!, text: `First words${PARA}${PARA}${words}` }, FILED[1]!];
    const { dir, output } = await committed(items, { filed: true, fixture: { format: bare } });
    const before = await compiledNow(dir);
    edit(path.join(output, 'a.md'), `\n\n${words}`, '');
    edit(path.join(output, 'b.md'), 'Beta', 'Bravo');
    edit(path.join(output, 'b.md'), 'Bee words', words);
    atTerminal(true, '3');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toContain(question(path.join(output, 'b.md')));
    expect(ran.exit).toBe(EXIT.failed);
    expect(await compiledNow(dir)).toBe(before);
  });

  it('keeps a new file out that holds the text of an item whose rename nobody picks', async () => {
    const { dir, output } = await committed(FILED, { filed: true, fixture: { format: bare } });
    const before = await compiledNow(dir);
    fs.writeFileSync(path.join(output, 'b.md'), '# Bravo\n');
    fs.writeFileSync(path.join(output, 'new.md'), '# New\n\nBee words\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--no-input');
    expect(ran.stderr).toContain(`${path.join(output, 'new.md')} cannot come in: `);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await compiledNow(dir)).toBe(before);
  });

  it('names the item that took the text of a section that went, and adds it once', async () => {
    const gone = { id: 'C', title: 'Gamma', text: 'Cee words go far.' };
    const { dir, output } = await committed([...ITEMS, gone], { fixture: { format: bare } });
    const text = fs.readFileSync(output, 'utf8');
    const at = text.search(/\n+#+ Gamma/);
    const moved = `First words\n\n${gone.text}`;
    fs.writeFileSync(output, `${text.slice(0, at).replace('First words', moved)}\n`);
    const uncompiled = async () =>
      await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    const first = await uncompiled();
    expect(first.exit).toBe(EXIT.failed);
    expect(first.stdout).toContain(
      '"Alpha" took text of it, so the project holds that text twice until you pick a fix.',
    );
    const once = await compiledNow(dir);
    expect(once.split(gone.text)).toHaveLength(3);
    const second = await uncompiled();
    expect(second.exit).toBe(EXIT.failed);
    expect(first.stdout).toContain('"Alpha" [A] maps back to its item.');
    expect(second.stdout).toBe(first.stdout.split('\n').slice(1).join('\n'));
    expect(await compiledNow(dir)).toBe(once);
  });

  it('says that the one file of a compile to one file went, which cannot map back', async () => {
    const { dir, output } = await committed();
    fs.rmSync(output);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran).toEqual({
      stdout: `${output}: the file went, and its items stay. It cannot map back: The one file of the compile went.\n`,
      stderr: '',
      exit: EXIT.failed,
    });
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
  });

  it('stops where the last commit holds no project there', async () => {
    const folder = scratchFolder('scriv-uncommitted');
    await initRepo(folder);
    await commitFiles(folder, { 'README.md': 'Notes' }, 'No project');
    const dir = onDisk(fixtureFiles({ items: ITEMS }, path.join(folder, 'Notes.scriv')));
    const ran = await scrivTools('project', 'uncompile', dir, '-o', path.join(folder, 'out.md'));
    expect(ran.exit).toBe(EXIT.notFound);
    expect(ran.stderr).toContain(
      `The last commit holds no project at ${dir}. Commit the project with git add and git commit, then run the command again.`,
    );
  });
});

/** The compile's text with "2" for its first "two". */
const oneNumbered = (text: string) => text.replace('two', '2');

/** A tool after Write that changes each file, and writes an index beside the compiled files. */
const numbered = (made: ReadonlyMap<string, string>, tool = oneNumbered) =>
  defineInputCommand({
    name: 'scriv-tools project uncompile',
    meta: { description: 'Uncompiles a compile with a tool after it.' },
    args: projectUncompileArgs,
    input: projectUncompileInput,
    run: (_context, args) =>
      runProjectUncompile(args, {
        files: [],
        source: () => Promise.resolve(BY_WORKING_TREE),
        ordered: async (model) => ({ ...model, order: await orderWith(model, BY_WORKING_TREE) }),
        whole: async (_committed, files) => ({
          texts: new Map(files.map(({ file, text }) => [file, tool(text)])),
          made,
        }),
      }),
  });

/** The project committed, and its file as the tool leaves it. */
async function tooled() {
  const made = await committed([
    { id: 'A', title: 'Alpha', text: 'One two three' },
    { id: 'B', title: 'Beta', text: 'Bee words' },
  ]);
  edit(made.output, 'two', '2');
  return made;
}

/** The files that a tool makes besides the compiled ones: none. */
const NONE = new Map<string, string>();

/** The question that the command asks of the tool's word that the person changed. */
const toolQuestion = (output: string) =>
  `${output}: A tool that runs after the compile wrote "2", and the file now has "too". Which words go into the project?\n  1. The file's words, with what the tool wrote in them.\n  2. None. Leave the change out.\n[1-2] `;

describe('project uncompile of a compile with a tool after Write', () => {
  it('finds no change in a file that only the tool changed', async () => {
    const { dir, output } = await tooled();
    const ran = await streams(numbered(NONE), [dir, '-o', output, '--dry-run']);
    expect(ran).toMatchObject({ exit: EXIT.done, stderr: '' });
  });

  it("asks of the tool's own words, and takes the file's on the first answer", async () => {
    const { dir, output } = await tooled();
    edit(output, '2', 'too');
    atTerminal(true, '1');
    const ran = await streams(numbered(NONE), [dir, '-o', output, '--quiet']);
    expect(ran.stderr.split(toolQuestion(output))).toHaveLength(2);
    expect(ran.exit).toBe(EXIT.done);
    expect(await compiledNow(dir)).toContain('One too three');
    const again = await streams(numbered(NONE), [dir, '-o', output, '--dry-run']);
    expect(again).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it("keeps the tool's words out of a run after one that changed the words beside them", async () => {
    const { dir, output } = await tooled();
    edit(output, 'Bee words', 'Bee sentences');
    for (const [piece, put] of [
      ['One', 'Our'],
      ['three', 'four'],
    ] as const) {
      expect((await streams(numbered(NONE), [dir, '-o', output, '--quiet'])).exit).toBe(EXIT.done);
      edit(output, piece, put);
    }
    expect((await streams(numbered(NONE), [dir, '-o', output, '--quiet'])).exit).toBe(EXIT.done);
    const text = await compiledNow(dir);
    expect(text).toContain('Our two four');
    expect(text).toContain('Bee sentences');
  });

  it.each([
    ['on the second answer', true, ['2']],
    ['on Ctrl+D', true, []],
    ['with no terminal', false, ['1']],
  ])('leaves the change out %s, and saves the others', async (_, tty, lines) => {
    const { dir, output } = await tooled();
    edit(output, '2', 'too');
    edit(output, 'Bee words', 'Bee sentences');
    atTerminal(tty, ...lines);
    const ran = await streams(numbered(NONE), [dir, '-o', output, '--quiet']);
    expect(ran.stderr.includes(toolQuestion(output))).toBe(tty);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain('wrote "2", and the file now has "too"');
    const text = await compiledNow(dir);
    expect(text).toContain('One two three');
    expect(text).toContain('Bee sentences');
  });

  it("asks once of each of the tool's words, though an answer brings another change back", async () => {
    const twice = [
      { id: 'A', title: 'Alpha', text: 'One two three' },
      { id: 'B', title: 'Beta', text: 'Four two five' },
    ];
    const { dir, output } = await committed(twice);
    edit(output, 'One two', 'One 2');
    edit(output, 'Four two', 'Four 2');
    const each = numbered(NONE, (text) => text.replaceAll('two', '2'));
    edit(output, 'One 2', 'One too');
    edit(output, 'Four 2', 'Four to');
    typed(true).write('2\n1\n');
    const ran = await streams(each, [dir, '-o', output, '--quiet']);
    expect(ran.stderr.split('Which words go into the project?')).toHaveLength(3);
    const text = await compiledNow(dir);
    expect(text).toContain('One two three');
    expect(text).toContain('Four to five');
  });

  it('names a changed file that a tool makes, and fails', async () => {
    const { dir, output } = await tooled();
    const index = path.join(path.dirname(output), 'index.md');
    const gone = path.join(path.dirname(output), 'gone.md');
    const command = numbered(
      new Map([
        [index, '# Index\n'],
        [gone, '# Gone\n'],
      ]),
    );
    const said = `${index} is a file that a tool makes after the compile, so a change to it cannot map back.`;
    fs.writeFileSync(index, '# Index\n');
    expect(await streams(command, [dir, '-o', output])).toMatchObject({ exit: EXIT.done });
    fs.writeFileSync(index, '# Mine\n');
    const dry = await streams(command, [dir, '-o', output, '--dry-run']);
    expect(dry.exit).toBe(EXIT.difference);
    expect(dry.stdout + dry.stderr).toContain(said);
    const ran = await streams(command, [dir, '-o', output]);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout + ran.stderr).toContain(said);
  });
});

/** The addresses that the links of an item go to, as `item export` writes them. */
async function linksOf(dir: string, id: string) {
  const name = path.join(scratchFolder('scriv-uncompile-links'), 'item');
  expect((await scrivTools('item', 'export', dir, `id:${id}`, '-o', name)).exit).toBe(EXIT.done);
  const [item]: ItemParagraphs[] = JSON.parse(fs.readFileSync(`${name}.json`, 'utf8'));
  return item!.paragraphs.flatMap(({ text }) =>
    text.flatMap(({ link }) => (link === undefined ? [] : [linkAddress(link)])),
  );
}

/** Three items, with two in one file, whose compile writes links with no anchors. */
async function linkedPages() {
  const made = await committed(
    [...FILED, { id: 'C', title: 'Gamma', custom: { targetfile: 'b.md' } }],
    {
      filed: true,
      fixture: { format: multiMarkdown(bare), compile: LINKS },
    },
  );
  edit(path.join(made.output, 'a.md'), 'First words', 'First [here](b.md) words');
  return made;
}

/** The question that the command asks of a link in `file`. */
const linkQuestion = (file: string) =>
  `${file}: the link "here" goes to b.md, which holds more than one item. Which item does it go to?\n  1. "Beta" [B].\n  2. "Gamma" [C].\n  3. None. Keep the link as written.\n  4. Leave the change out.\n[1-4] `;

describe('project uncompile of a link that fits two items', () => {
  it.each([
    ['1', 'scrivlnk://B'],
    ['2', 'scrivlnk://C'],
    ['3', 'b.md'],
  ])('asks once, and makes the link on answer %s', async (answer, link) => {
    const { dir, output } = await linkedPages();
    atTerminal(true, answer);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.split(linkQuestion(path.join(output, 'a.md')))).toHaveLength(2);
    expect(ran.exit).toBe(EXIT.done);
    expect(await linksOf(dir, 'A')).toEqual([link]);
  });

  it.each([
    ['on the last answer', true, ['4']],
    ['on Ctrl+D', true, []],
    ['with no terminal', false, ['1']],
  ])('leaves the change out %s, and names the link', async (_, tty, lines) => {
    const { dir, output } = await linkedPages();
    atTerminal(tty, ...lines);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.includes(linkQuestion(path.join(output, 'a.md')))).toBe(tty);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain('The link "here" to b.md can go to "Beta", "Gamma"');
    expect(JSON.stringify(await paragraphsOf(dir, 'A'))).not.toContain('here');
  });
});

/** A link of a text to a web address. */
const webLink = (address: string, words: string) =>
  String.raw`{\field{\*\fldinst{HYPERLINK "${address}"}}{\fldrslt ${words}}}`;

/** A project whose compile converts no links, with one text, and its file with an edit of the text. */
async function plainLinked(text: string, piece: string, put: string) {
  const made = await committed([{ id: 'A', title: 'Alpha', text }], { fixture: { format: bare } });
  edit(made.output, piece, put);
  return made;
}

describe('project uncompile of a link that the compile writes as its words', () => {
  const ONE = webLink('https://one.test', 'one');
  const TWO = webLink('https://two.test', 'two');
  const ASKED =
    'the project links "two" to https://two.test, and the file has those words with no link.';
  const KEPT = 'the project keeps the link "two" to https://two.test';

  /** A file that has one of its two links as a link, and a new word. */
  const unlinked = () =>
    plainLinked(
      `See ${ONE} and ${TWO} now.`,
      'See one and two now.',
      'See [one](https://one.test) and two then.',
    );

  it('goes on the answer that takes it out', async () => {
    const { dir, output } = await unlinked();
    atTerminal(true, '1');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.split(ASKED)).toHaveLength(2);
    expect(ran.exit).toBe(EXIT.done);
    expect(await linksOf(dir, 'A')).toEqual(['https://one.test']);
  });

  it.each([
    ['on the answer to keep it', true, ['2'], []],
    ['on Ctrl+D', true, [], []],
    ['with --no-input', true, ['1'], ['--no-input']],
    ['with no terminal', false, ['1'], []],
  ])('stays %s, and the other change comes in', async (_, tty, lines, more) => {
    const { dir, output } = await unlinked();
    atTerminal(tty, ...lines);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, ...more);
    expect(ran.stderr.includes(ASKED)).toBe(tty && more.length === 0);
    expect(ran.stdout).toContain(KEPT);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await linksOf(dir, 'A')).toEqual(['https://one.test', 'https://two.test']);
    expect((await paragraphsOf(dir, 'A'))[0]!.text).toBe('See one and two then.');
  });

  it('is asked about once, though an answer takes another link out', async () => {
    const { dir, output } = await plainLinked(
      `See ${ONE}, ${webLink('https://red.test', 'red')} and ${TWO} now.`,
      'See one, red and two now.',
      'See [one](https://one.test), red and two now.',
    );
    typed(true).write('2\n1\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.stderr.split('the project links "')).toHaveLength(3);
    expect(ran.stdout).toContain('the project keeps the link "red" to https://red.test');
    expect(ran.exit).toBe(EXIT.failed);
    expect(await linksOf(dir, 'A')).toEqual(['https://one.test', 'https://red.test']);
  });

  it('is named with --dry-run and --json, with no question and no change', async () => {
    const { dir, output } = await unlinked();
    atTerminal(true, '1');
    const dry = ['--dry-run', '--json'];
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, ...dry);
    expect(ran.stderr).not.toContain(ASKED);
    expect(JSON.parse(ran.stdout).report.linksLeft).toEqual([expect.stringContaining(KEPT)]);
    expect((await paragraphsOf(dir, 'A'))[0]!.text).toBe('See one and two now.');
  });

  it('exits with 1 with --dry-run too, where the file has no other change', async () => {
    const { dir, output } = await plainLinked(
      `See ${ONE} and ${TWO}`,
      'See one',
      'See [one](https://one.test)',
    );
    const exits: (number | undefined)[] = [];
    for (const more of ['--dry-run', '--no-input']) {
      const ran = await scrivTools('project', 'uncompile', dir, '-o', output, more);
      expect(ran.stdout).toContain(KEPT);
      exits.push(ran.exit);
    }
    expect(exits).toEqual([EXIT.failed, EXIT.failed]);
  });

  it('comes in at no guessed place with --no-input, beside the other edits', async () => {
    const { dir, output } = await plainLinked(
      `Go ${webLink('https://a.test', 'here')} x.${PARA}${PARA}Plain y.`,
      'Go here x.\n\nPlain y.',
      'Other y.\n\nCome here now.\n\nStay here then.',
    );
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--no-input');
    expect(ran.stdout).toContain('the link "here" to https://a.test goes out of the project');
    expect(ran.exit).toBe(EXIT.failed);
    expect(await linksOf(dir, 'A')).toEqual([]);
    expect(JSON.stringify(await paragraphsOf(dir, 'A'))).toContain('Stay here then.');
  });

  it('goes out with its words, and the result names it', async () => {
    const { dir, output } = await plainLinked(`See ${TWO} now.`, 'See two', 'See that');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.stdout).toContain('the link "two" to https://two.test');
    expect(ran.exit).toBe(EXIT.done);
    expect(await linksOf(dir, 'A')).toEqual([]);
  });

  it.each([
    ['goes out on the first answer', ['1'], undefined, EXIT.done],
    ['goes to the second place', ['3'], 2, EXIT.done],
    ['goes to the first place', ['2'], 1, EXIT.done],
    ['goes out on the last answer, which names it', ['4'], undefined, EXIT.failed],
  ])('%s, where its words are at two new places', async (_, lines, at, exit) => {
    const { dir, output } = await plainLinked(
      `Go ${webLink('https://a.test', 'here')} x.${PARA}${PARA}Plain y.`,
      'Go here x.\n\nPlain y.',
      'Plain y.\n\nCome here now.\n\nStay here then.',
    );
    atTerminal(true, ...lines);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output);
    expect(ran.stderr).toContain('the words of the link "here" to https://a.test moved');
    expect(ran.exit).toBe(exit);
    const name = path.join(scratchFolder('scriv-uncompile-links'), 'item');
    await scrivTools('item', 'export', dir, 'id:A', '-o', name);
    const [item]: ItemParagraphs[] = JSON.parse(fs.readFileSync(`${name}.json`, 'utf8'));
    const linked = item!.paragraphs
      .filter(({ text }) => text.length > 0)
      .findIndex(({ text }) => text.some(({ link }) => link));
    expect(linked).toBe(at ?? -1);
  });
});

describe('project uncompile of two links that fit two items', () => {
  it('asks once of each, though an answer brings the other change back', async () => {
    const { dir, output } = await linkedPages();
    const file = path.join(output, 'new.md');
    fs.writeFileSync(file, '# New\n\nSee [there](b.md).\n');
    typed(true).write('4\n2\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.split('Which item does it go to?')).toHaveLength(3);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await linksOf(dir, 'A')).toEqual([]);
    expect(await draftTitles(dir)).toContain('New');
  });
});

describe('project uncompile of a new file with a link', () => {
  it('goes to the item of a page that the project compiles', async () => {
    const { dir, output } = await committed(FILED, {
      filed: true,
      fixture: { format: bare, compile: LINKS },
    });
    fs.writeFileSync(
      path.join(output, 'new.md'),
      '# New\n\nSee [Bee](./b.md) and [site](https://example.com).\n',
    );
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    fs.rmSync(output, { recursive: true });
    await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
    const written = fs.readFileSync(path.join(output, 'new.md'), 'utf8');
    expect(written).toContain('See [Bee](b.md) and [site](https://example.com).');
  });

  it('stays out with no terminal where the link fits two items, and comes in on an answer', async () => {
    const { dir, output } = await linkedPages();
    edit(path.join(output, 'a.md'), 'First [here](b.md) words', 'First words');
    const file = path.join(output, 'new.md');
    fs.writeFileSync(file, '# New\n\nSee [here](b.md).\n');
    atTerminal(false);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(
      `${file} cannot come in: The link "here" to b.md can go to "Beta", "Gamma"`,
    );
    expect(await draftTitles(dir)).not.toContain('New');
    atTerminal(true, '2');
    const again = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(again.stderr).toContain(linkQuestion(file));
    expect(again.exit).toBe(EXIT.done);
    expect(await draftTitles(dir)).toContain('New');
  });
});

/** Compile settings that write links and footnotes. */
const linksAndNotes: FixtureOptions['compile'] = (settings) => {
  LINKS(settings);
  settings.projectSettings.options.removeFootnotes = false;
};

/** The project that writes links and footnotes, and its files with these edits and new files. */
async function newlyLinked(change: Record<string, (text: string) => string>, format = bare) {
  const made = await committed(FILED, {
    filed: true,
    fixture: {
      format,
      compile: linksAndNotes,
      topLevel: [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' }],
    },
  });
  for (const [name, now] of Object.entries(change)) {
    const file = path.join(made.output, name);
    fs.writeFileSync(file, now(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''));
  }
  return made;
}

/** What a compile of the project writes to a file after the uncompile. */
async function compiledAgain(dir: string, output: string, name: string) {
  fs.rmSync(output, { recursive: true });
  await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
  return fs.readFileSync(path.join(output, name), 'utf8');
}

/** A link to `address` in the first item's text. */
const toAddress = (address: string) => (text: string) =>
  text.replace('First words', `First [here](${address}) words`);

const LINKED_NOTE = () => '# More\n\nSome words.[^1]\n\n[^1]: Or [there](./b.md) it is.\n';

const TWO_SECTIONS = () => '# One\n\nOne text.\n\n# Two\n\nTwo text.\n';

describe('project uncompile of a link to what the same edit makes', () => {
  it.each<[string, Record<string, (text: string) => string>, string, string]>([
    [
      'a new document of another file',
      {
        'a.md': toAddress('./b.md#new-part'),
        'b.md': (text) => `${text.trimEnd()}\n\n# New part\n\nPart text.\n`,
      },
      'a.md',
      '[here](b.md#new-part)',
    ],
    [
      'a new document of its own file',
      {
        'a.md': (text) => `${toAddress('#new-part')(text).trimEnd()}\n\n# New part\n\nPart text.\n`,
      },
      'a.md',
      '[here](#new-part)',
    ],
    [
      'a new file',
      { 'a.md': toAddress('new.md'), 'new.md': () => '# New\n\nNew text.\n' },
      'a.md',
      '[here](new.md)',
    ],
    [
      'a later section of a new file',
      { 'a.md': toAddress('./new.md#two'), 'new.md': TWO_SECTIONS },
      'a.md',
      '[here](new.md#two)',
    ],
    [
      'a new file, beside a link to a site',
      {
        'a.md': (text) => toAddress('new.md')(text).replace('words', '[site](https://a.example)'),
        'new.md': () => '# New\n\nNew text.\n',
      },
      'a.md',
      'First [here](new.md) [site](https://a.example)',
    ],
    [
      'a new file from two links side by side, beside addresses in a footnote',
      {
        'more.md': () =>
          '# More\n\nSee [here](new.md)[ now](new.md)[^n].\n\n[^n]: At [one](new.md)[ two](new.md), [a site](https://a.example) and https://c.example too.\n',
        'new.md': () => '# New\n\nNew text.\n',
      },
      'more.md',
      '[here now](new.md)',
    ],
    [
      'a new file from another new file alone',
      {
        'more.md': () => '# More\n\nSee [here](new.md) now.\n',
        'new.md': () => '# New\n\nNew text.\n',
      },
      'more.md',
      '[here](new.md)',
    ],
    [
      'a new file from another new file, in a footnote too',
      {
        'more.md': () =>
          '# More\n\nSee [here](new.md) now.[^1]\n\n[^1]: Or [there](./b.md) it is.\n',
        'new.md': () => '# New\n\nNew text.\n',
      },
      'more.md',
      '[here](new.md)',
    ],
  ])('goes to the item of %s', async (_name, change, file, written) => {
    const { dir, output } = await newlyLinked(change);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toBe('');
    expect(ran.exit).toBe(EXIT.done);
    const text = await compiledAgain(dir, output, file);
    expect(text).toContain(written);
  });

  it('stays an address where the new file has no such heading', async () => {
    const { dir, output } = await newlyLinked({
      'a.md': toAddress('new.md#none'),
      'new.md': () => '# New\n\nNew text.\n',
    });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    expect(await linksOf(dir, 'A')).toEqual(['new.md#none']);
  });

  it('asks of a new file beside the new place of a file that moved', async () => {
    const { dir, output } = await newlyLinked({});
    const top = path.dirname(dir);
    await stage(top, '.');
    await commitFiles(top, {}, 'The compiled files');
    fs.mkdirSync(path.join(output, 'in'));
    fs.renameSync(path.join(output, 'a.md'), path.join(output, 'in', 'a.md'));
    await remove({ fs: { promises: fs.promises }, dir: top, filepath: 'docs/a.md' });
    await stage(top, '.');
    edit(path.join(output, 'in', 'a.md'), 'First words', 'First [here](b.md) words');
    fs.writeFileSync(path.join(output, 'in', 'b.md'), '# Other\n\nText of its own.\n');
    atTerminal(false);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stdout).toContain('The link "here" to b.md can go to "Beta", "Other"');
  });

  it('goes to an item beside what the raw markup style keeps', async () => {
    const fixture: Partial<FixtureOptions> = {
      format: (format) => {
        bare(format);
        fenced(format);
        format.styles!.push({ name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true });
      },
      compile: linksAndNotes,
    };
    const { dir, output } = await committed(FILED, { filed: true, fixture });
    const kept = '[^n]: A **bold** [word](b.md "Tip").';
    const page = `# New\n\n<!-- item B -->\n\nSee [it](b.md) here.\n\n\`\`\`\nlet x;\n\`\`\`\n\nMore[^n].\n\n${kept}\n`;
    fs.writeFileSync(path.join(output, 'new.md'), page);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    // The compile of the raw markup style writes no empty line around it.
    expect(ran.stderr).toContain(`differs from ${path.join(output, 'new.md')}, first at line 4.`);
    expect(ran.exit).toBe(EXIT.failed);
    const made = await compiledAgain(dir, output, 'new.md');
    expect(made).toContain('See [it](b.md) here.');
    expect(made).toContain('let x;');
    expect(made).toContain('<!-- item B -->');
    expect(made).toContain(kept);
  });

  it('goes to an item of the project from a footnote of a new file', async () => {
    const { dir, output } = await newlyLinked({ 'more.md': LINKED_NOTE });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    expect(await compiledAgain(dir, output, 'more.md')).toContain('[there](b.md)');
  });

  it('asks which section of a new file its path names, and makes the link', async () => {
    const change = { 'a.md': toAddress('new.md'), 'new.md': TWO_SECTIONS };
    const { dir, output } = await newlyLinked(change, multiMarkdown(bare));
    atTerminal(true, '2');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    const file = path.join(output, 'new.md');
    expect(ran.stderr).toContain(
      `${path.join(output, 'a.md')}: the link "here" goes to new.md, which holds more than one item. Which item does it go to?\n  1. "One" [${file}#one].\n  2. "Two" [${file}#two].\n`,
    );
    expect(ran.exit).toBe(EXIT.done);
    expect(await compiledAgain(dir, output, 'a.md')).toContain('[here](new.md)');
  });

  it('stays out with no terminal where it fits two new items, and the new file comes in', async () => {
    const change = { 'a.md': toAddress('new.md'), 'new.md': TWO_SECTIONS };
    const { dir, output } = await newlyLinked(change, multiMarkdown(bare));
    atTerminal(false);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain('The link "here" to new.md can go to "One", "Two"');
    expect(await draftTitles(dir)).toEqual(expect.arrayContaining(['One', 'Two']));
    expect(await linksOf(dir, 'A')).toEqual([]);
  });

  it('keeps a new file out whose link waits on a new document that stays out with it', async () => {
    const { dir, output } = await newlyLinked(
      {
        'b.md': (text) => text.replace('Bee words', '# New part\n\nOther text'),
        'new.md': () => '# New\n\nBee words. See [it](b.md).\n',
      },
      multiMarkdown(bare),
    );
    atTerminal(false);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(await draftTitles(dir)).toEqual(['Alpha', 'Beta']);
    expect(ran.stderr).toContain(
      `${path.join(output, 'new.md')} cannot come in: The link "it" to b.md can go to "Beta", "New part"`,
    );
  });

  it('stays an address where the new file stays out', async () => {
    const { dir, output } = await newlyLinked({
      'a.md': toAddress('new.md'),
      'new.md': () => '# New\n\nSee [it](b.md "A title").\n',
    });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(
      `${path.join(output, 'new.md')} cannot come in: The link "it" has the title "A title", which a project can't hold. Take the title off the link.`,
    );
    expect(await draftTitles(dir)).not.toContain('New');
    expect(await linksOf(dir, 'A')).toEqual(['new.md']);
  });

  it.each([
    ['1', 'the item that takes the new title', 'B'],
    ['2', 'the new document in the place of the item', undefined],
  ])('goes, on answer %s to a heading and text that changed, to %s', async (answer, _to, id) => {
    const link = toAddress('b.md#bravo');
    const { dir, output } = await newlyLinked({
      'a.md': (text) => link(text),
      'b.md': () => '# Bravo\n\nOther text of its own.\n',
      'new.md': () => '# New\n\nSee [it](b.md#bravo) and [first](a.md).\n',
      'plain.md': () => '# Plain\n\nNo link.\n',
    });
    atTerminal(true, answer);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    expect((await linksOf(dir, 'A')).includes('scrivlnk://B')).toBe(id === 'B');
    expect(await compiledAgain(dir, output, 'a.md')).toContain('[here](b.md)');
    const made = fs.readFileSync(path.join(output, 'new.md'), 'utf8');
    expect(made).toContain('[it](b.md) and [first](a.md)');
  });

  it('goes to a new file from a footnote of an item', async () => {
    const { dir, output } = await newlyLinked({
      'a.md': (text) =>
        `${text.replace('First words', 'First words[^1]').trimEnd()}\n\n[^1]: See [it](new.md) too.\n`,
      'new.md': () => '# New\n\nNew text.\n',
    });
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    expect(await compiledAgain(dir, output, 'a.md')).toContain('[it](new.md)');
  });

  it('stays an address where the person picks none of the new items', async () => {
    const change = { 'a.md': toAddress('new.md'), 'new.md': TWO_SECTIONS };
    const { dir, output } = await newlyLinked(change, multiMarkdown(bare));
    atTerminal(true, '3');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.exit).toBe(EXIT.done);
    expect(await linksOf(dir, 'A')).toEqual(['new.md']);
  });

  it('says that only the capitals of the address differ', async () => {
    const { dir, output } = await newlyLinked({ 'a.md': toAddress('B.md') });
    atTerminal(true, '3');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toContain(
      'the link "here" goes to B.md, whose capitals differ from those of the item\'s address. Which item does it go to?\n  1. "Beta" [B]. The compile then writes b.md.\n',
    );
    expect(ran.stdout).toContain(
      'The link "here" to B.md differs in its capitals from the address of "Beta".',
    );
  });
});

/** Titled sections in capitals. */
const inCapitals: FixtureOptions['format'] = (format) => {
  bare(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase' };
};

/** The project committed, and its file with a new heading after its last text. */
async function headed() {
  const made = await committed(ITEMS, { fixture: { format: lossy } });
  edit(made.output, 'Bee words', 'Bee words\n\n# NEW PART\n\nNew words');
  return made;
}

/** The question of the place of the new heading. */
const placeQuestion = (output: string) =>
  `${output}: the new heading "# NEW PART" can go to more than one place in the binder. Where does it go?\n  1. In "Beta".\n  2. After "Beta".\n  3. Leave the change out.\n[1-3] `;

/** The question of the case of the new title. */
const caseQuestion = (output: string) =>
  `${output}: the compile changes the case of titles, so the case of the new heading "# NEW PART" is lost. Which title does the new document take?\n  1. "NEW PART", as the file has it.\n  2. "New Part", a capital on each word.\n  3. "New part", a capital on the first word.\n  4. Leave the change out.\n[1-4] `;

describe('project uncompile of a new heading that the compile loses the place or case of', () => {
  it('asks the place, then the case, each once, and makes the document', async () => {
    const { dir, output } = await headed();
    atTerminal(true, '2', '3');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.split(placeQuestion(output))).toHaveLength(2);
    expect(ran.exit).toBe(EXIT.done);
    expect((await draftTitles(dir)).slice(-2)).toEqual(['Beta', 'New part']);
  });

  it.each([
    ['with the place left out', true, ['3'], 'compiles the same at 2 places'],
    ['with the case left out', true, ['2', '4'], 'lost its case'],
    ['on Ctrl+D', true, [], 'compiles the same at 2 places'],
    ['with no terminal', false, ['2', '3'], 'compiles the same at 2 places'],
  ])('changes nothing %s, and says why', async (_, tty, lines, why) => {
    const { dir, output } = await headed();
    atTerminal(tty, ...lines);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.includes(placeQuestion(output))).toBe(tty);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain(why);
    expect(await draftTitles(dir)).not.toContain('New part');
  });

  it.each([
    ['1', 'NEW PART'],
    ['2', 'New Part'],
    ['3', 'New part'],
  ])('asks the case alone where one place fits, and takes answer %s', async (answer, title) => {
    const { dir, output } = await committed(ITEMS, { fixture: { format: inCapitals } });
    edit(output, 'Bee words', 'Bee words\n\n# NEW PART\n\nNew words');
    atTerminal(true, answer);
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr.split(caseQuestion(output))).toHaveLength(2);
    expect(ran.exit).toBe(EXIT.done);
    expect((await draftTitles(dir)).at(-1)).toBe(title);
  });

  it('asks of each new heading in the order of the file, and once of the one left out', async () => {
    const { dir, output } = await headed();
    edit(output, 'New words', 'New words\n\n# LAST PART\n\nLast words');
    typed(true).write('3\n2\n3\n');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    const asked = [...ran.stderr.matchAll(/the new heading "# (\w+) PART" can go/g)];
    expect(asked.map(([, word]) => word)).toEqual(['NEW', 'LAST']);
  });

  it('names the place after an item with no title by its ID', async () => {
    const items = [ITEMS[0]!, { id: 'B', text: 'Bee words' }];
    const { dir, output } = await committed(items, { fixture: { format: lossy } });
    edit(output, 'Bee words', 'Bee words\n\n# NEW PART\n\nNew words');
    atTerminal(true, '3');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toContain('  1. In "B".\n  2. After "B".\n');
  });

  it('moves the subdocuments after a place into the new document that takes it', async () => {
    const items = [{ ...ITEMS[0]!, children: [ITEMS[1]!] }];
    const { dir, output } = await committed(items, { fixture: { format: lossy } });
    edit(output, 'First words', 'First words\n\n# NEW PART\n\nNew words');
    atTerminal(true, '2', '1');
    const ran = await scrivTools('project', 'uncompile', dir, '-o', output, '--quiet');
    expect(ran.stderr).toContain(
      '  2. After "Alpha". Its subdocuments move into the new document.\n',
    );
    expect(ran.exit).toBe(EXIT.done);
    expect(await draftTitles(dir)).toEqual(['Alpha', 'NEW PART']);
    expect(await compiledNow(dir)).toBe(fs.readFileSync(output, 'utf8'));
  });
});

/** Selects one document, as Scrivener saves it. */
const select = async (dir: string, id: string) =>
  await disk.writeFile(
    path.join(dir, 'Settings', 'ui-common.xml'),
    new TextEncoder().encode(
      `<?xml version="1.0" encoding="UTF-8"?>\n<UIStates><Binder><Selection><ItemID>${id}</ItemID></Selection></Binder></UIStates>\n`,
    ),
  );

describe('project uncompile with a contents filter whose documents change by themselves', () => {
  /** The filter keeps the current selection. */
  const onSelection: Partial<FixtureOptions> = {
    compile: ({ projectSettings }) => {
      projectSettings.content!.filter = { state: 'On', exclude: false, type: 'CurrentSelection' };
    },
  };
  it('writes no text of one document into another that is selected now', async () => {
    const { dir, output } = await committed(ITEMS, { fixture: onSelection });
    await select(dir, 'A');
    await scrivTools('project', 'compile', dir, '-o', output, '--quiet-placeholders');
    await select(dir, 'B');
    const text = path.join(dir, 'Files', 'Data', 'B', 'content.rtf');
    const before = fs.readFileSync(text, 'utf8');
    const { stderr, exit } = await scrivTools(
      'project',
      'uncompile',
      dir,
      '-o',
      output,
      '--no-input',
    );
    expect(fs.readFileSync(text, 'utf8')).toBe(before);
    expect(exit).toBe(EXIT.failed);
    expect(stderr).toContain('“Filter: Documents in Current Selection” (Contents tab, Filter)');
    expect(stderr).toContain('Take the changes into the project by hand.');
  });
});
