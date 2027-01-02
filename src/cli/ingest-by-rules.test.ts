import * as fs from 'node:fs';
import * as promises from 'node:fs/promises';
import * as path from 'node:path';
import { remove } from 'isomorphic-git';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { defineCommand } from '@magicians/command-line/commands';
import type { GroupedTool, Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { assigned, LINKS, linkTo, mmd, withTargetFile } from '../../test/compile-project.ts';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { disk } from '@magicians/filesystem/disk';
import { initRepo, outsideRepo, scratchFolder, stage } from '../../test/disk-repos.ts';
import { atTerminal, terminalBack, typed } from '../../test/typed-terminal.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { spaced } from '../../test/round-trip.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { onDisk } from '../../test/memory-node-fs.ts';
import { orderWith } from '../../test/compile-orders.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { listFormats } from '../compile/compile-format.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { setFormatDesign } from '../compile/format-edit.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import { SCRIVENER_STYLE } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { setItem } from '../binder/binder-edit.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { MOST_BYTES } from '../git/moved-files.ts';
import { onlyFilePattern } from '../markdown/classify-file-rules.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { readModel } from '../project/model.ts';
import { createProject } from '../project/new-project.ts';
import { openProject } from '../project/open-project.ts';
import { flatten } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { SourceSettings } from '../steps/source-settings.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

/** The Source step's settings of each project, by its folder. */
const sources = new Map<string, SourceSettings>();

/** The folder that each project keeps for its ingest, by the project's folder. */
const keptFolders = new Map<string, string>();

/** The styles that an ingest found, by the project's folder, where its order takes them. */
const heard = new Map<string, MarkdownStyle[]>();

beforeAll(async () => {
  const [{ tool }, { itemIngestArgs, itemIngestInput }, { runItemIngest }, { defineInputCommand }] =
    await Promise.all([
      import('./main.ts'),
      import('./item-ingest-args.ts'),
      import('./text.ts'),
      import('./input-command.ts'),
    ]);
  const ingestCommand = defineInputCommand({
    name: 'scriv-tools item ingest',
    meta: { description: 'Ingests by the settings of each project.' },
    args: itemIngestArgs,
    input: itemIngestInput,
    run: (_context, args) =>
      runItemIngest(args, {
        files: [],
        source: async ({ dir }) => sources.get(dir),
        ingestsFrom: async ({ dir }) => keptFolders.get(dir),
        ...(heard.has(args.project)
          ? { takesStyle: (style) => void heard.get(args.project)!.push(style) }
          : {}),
        ordered: async (model) => ({
          ...model,
          order: await orderWith(model, sources.get(model.project.dir)!),
        }),
      }),
  });
  const item = defineCommand({ meta: {}, subCommands: { ingest: ingestCommand } });
  run.command = {
    ...tool,
    groups: [{ title: 'Items', commands: { item }, wholeNames: true }],
  } satisfies GroupedTool;
});

afterEach(() => {
  terminalBack();
  vi.restoreAllMocks();
});

/** A file of two sections. */
const SECTIONS = '# One\n\nText one.\n\n# Two\n\nText two.\n';

/** A file of one quote. */
const QUOTED = { 'a.md': '> Quoted.\n' };

/** A project whose compile format names no style of a quote, so the mapping names it. */
const NO_QUOTE_STYLE = {
  fixture: {
    format: (format: Scrformat) => {
      mmd(format).blockQuoteStyleId = undefined;
    },
  },
};

/** Gives both section types As-Is, which writes an item's text alone, so both fit every file. */
const alike: FixtureOptions['compile'] = (settings) => {
  for (const each of assigned(settings)) {
    each.layoutId = AS_IS_LAYOUT;
  }
};

/** Writes files in a folder, by their paths from there. */
function write(folder: string, texts: Record<string, string>): void {
  for (const [file, text] of Object.entries(texts)) {
    const full = path.join(folder, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
}

/**
 * A project whose order has these settings of the Source step, and a folder of Markdown files beside
 * it. Both are in no git repository, unless `repository` says so.
 */
async function opened(
  settings: SourceSettings,
  texts: Record<string, string>,
  {
    repository = false,
    fixture = {},
  }: { repository?: boolean; fixture?: Partial<FixtureOptions> } = {},
) {
  const scratch = scratchFolder('scriv-ingest');
  const top = repository ? scratch : outsideRepo(scratch);
  if (repository) {
    await initRepo(top);
  }
  const scriv = path.join(top, 'Book.scriv');
  onDisk(
    fixtureFiles(
      {
        items: [{ id: 'NOTES', type: 'Folder', title: 'Notes' }],
        scrivx: withTargetFile,
        compile: alike,
        ...fixture,
      },
      scriv,
    ),
  );
  sources.set(scriv, settings);
  const docs = path.join(top, 'docs');
  write(docs, texts);
  return { top, scriv, docs };
}

/** The file of the project's compile format. */
function formatFile(scriv: string): string {
  const folder = path.join(scriv, 'Settings', 'Compile Formats');
  return path.join(folder, fs.readdirSync(folder)[0]!);
}

/** Runs `item ingest` of a folder under Notes. */
const ingest = (scriv: string, source: string, ...options: string[]) =>
  streams(run.command!, ['item', 'ingest', scriv, 'id:NOTES', source, ...options]);

/** The items under Notes. */
async function under(scriv: string) {
  const { binder } = await openProject(scriv);
  return flatten(flatten(binder).find(({ id }) => id === 'NOTES')!.children);
}

/** Each item under Notes, by its title, with its TargetFile and its section type. */
async function taken(scriv: string) {
  return (await under(scriv)).map(({ title, metadata }) => [
    title,
    metadata?.custom.targetfile,
    metadata?.sectionType?.id,
  ]);
}

/** The section type of the item of each file under Notes. */
const typesIn = async (scriv: string) =>
  Object.fromEntries((await taken(scriv)).map(([, file, type]) => [file, type]));

/** Each item under Notes, by its title, with the value of its Path field. */
const pathsIn = async (scriv: string) =>
  (await under(scriv)).map(({ title, metadata }) => [title, metadata?.custom.path]);

/** The name of the style of each paragraph of the items under Notes that has one. */
async function stylesIn(scriv: string) {
  const { project, documents } = await readModel(await openProject(scriv));
  const items = await under(scriv);
  const texts = await Promise.all(items.map(({ id }) => documents.promises.text(id)));
  return texts.flatMap((text) => readParagraphs(project, text).flatMap(({ style }) => style ?? []));
}

/** Every file under a folder, with its text. */
const held = (folder: string) =>
  Object.fromEntries(
    fs
      .readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((file) => fs.statSync(path.join(folder, file)).isFile())
      .map((file) => [file, fs.readFileSync(path.join(folder, file), 'utf8')]),
  );

const REFERENCE = { match: 'path', pattern: 'reference/*.md', sectionType: 'T-HEADING' } as const;

describe('item ingest of a link to a file that is not there', () => {
  const GONE = 'the file stays out, since it is a link to a file that is not there.';

  it('takes the other files in, names the link, and fails', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'Words.\n' });
    fs.mkdirSync(path.join(docs, 'packages'));
    fs.symlinkSync('../../gone/readme.md', path.join(docs, 'packages', 'loader.md'));
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.failed);
    expect(JSON.parse(ran.stdout).leftOut).toEqual([`packages/loader.md: ${GONE}`]);
    expect(await taken(scriv)).toEqual([['a', 'a.md', undefined]]);
  });

  it('does the same with no rules', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'Words.\n' });
    sources.delete(scriv);
    fs.symlinkSync('gone.png', path.join(docs, 'shot.png'));
    const plain = await ingest(scriv, docs, '--field', 'targetfile');
    expect(plain.exit).toBe(EXIT.done);
    fs.symlinkSync('../gone.md', path.join(docs, 'b.md'));
    fs.writeFileSync(path.join(docs, 'c.md'), 'More.\n');
    const ran = await ingest(scriv, docs, '--field', 'targetfile');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain(`b.md: ${GONE}`);
    expect((await taken(scriv)).map(([title]) => title)).toEqual(['a', 'c']);
  });
});

describe('item ingest into a project from `project new`', () => {
  it.each(['docs', 'docs/a.md'])('keeps the empty lines of the files, for %s', async (source) => {
    const { top } = await opened({ rules: {} }, { 'a.md': SECTIONS });
    const project = await createProject(top, 'New', 'Mac', memoryFiles());
    project.customFields.push({ id: 'targetfile', type: 'Text', title: 'TargetFile' });
    await saveProject(project, {});
    const scriv = onDisk(project);
    sources.set(scriv, { rules: {} });
    const file = path.join(top, source);
    const ran = await streams(run.command!, ['item', 'ingest', scriv, 'path:Draft', file]);
    expect(ran.exit).toBe(EXIT.done);
    const { files } = await compileFiles(await readModel(await openProject(scriv)), 'targetfile');
    expect(files.map(({ name, text }) => [name, text])).toEqual([['a.md', SECTIONS]]);
  });
});

/** A project that keeps its folder of files, and took all of it in. */
async function keeping() {
  const files = { 'README.md': 'Top.\n', 'guide/README.md': 'Guide.\n' };
  const made = await opened({ rules: {} }, files);
  keptFolders.set(made.scriv, made.docs);
  expect((await ingest(made.scriv, made.docs)).exit).toBe(EXIT.done);
  const before = await taken(made.scriv);
  expect(before.map(([, file]) => file)).toEqual(['guide', 'guide/README.md', 'README.md']);
  return { ...made, before };
}

/** The text of the item of each file under Notes. */
async function wordsIn(scriv: string) {
  const { project, documents } = await readModel(await openProject(scriv));
  const items = (await under(scriv)).filter(({ type }) => type === 'Text');
  return await Promise.all(
    items.map(async ({ id, metadata }) => [
      metadata?.custom.targetfile,
      readParagraphs(project, await documents.promises.text(id)).flatMap(({ text }) =>
        text.map((piece) => piece.text),
      ),
    ]),
  );
}

describe('item ingest of a part of the folder that the project keeps', () => {
  it('updates the item of a file, and makes no second page', async () => {
    const { scriv, docs, before } = await keeping();
    write(docs, { 'guide/README.md': 'Other words.\n' });
    const ran = await ingest(scriv, path.join(docs, 'guide', 'README.md'), '--json');
    expect(ran.exit).toBe(EXIT.done);
    expect(JSON.parse(ran.stdout)).toMatchObject({ newItems: 0, leftOut: [], standing: [] });
    expect(await taken(scriv)).toEqual(before);
    expect(await wordsIn(scriv)).toEqual([
      ['guide/README.md', ['Other words.']],
      ['README.md', ['Top.']],
    ]);
  });

  it('puts a new file under the items of its folders, as the whole folder does', async () => {
    const { scriv, docs } = await keeping();
    write(docs, { 'guide/deep/new.md': 'New.\n' });
    expect((await ingest(scriv, path.join(docs, 'guide', 'deep', 'new.md'))).exit).toBe(EXIT.done);
    const guide = (await under(scriv)).find(({ title }) => title === 'guide')!;
    expect(guide.children.map(({ title }) => title)).toEqual(['README', 'deep']);
    expect(guide.children[1]!.children.map(({ metadata }) => metadata?.custom.targetfile)).toEqual([
      'guide/deep/new.md',
    ]);
  });

  it('takes a folder in it alone, and says nothing of the files beside that folder', async () => {
    const { scriv, docs, before } = await keeping();
    fs.rmSync(path.join(docs, 'guide', 'README.md'));
    write(docs, { 'guide/b.md': 'Bee.\n' });
    const ran = await ingest(scriv, path.join(docs, 'guide'), '--json');
    expect(ran.exit).toBe(EXIT.done);
    const { standing } = JSON.parse(ran.stdout);
    expect(standing).toEqual([expect.stringMatching(/^guide\/README\.md: the folder does not/)]);
    expect(await taken(scriv)).toEqual([
      ...before.slice(0, 2),
      ['b', 'guide/b.md', undefined],
      before[2],
    ]);
  });

  it('stops at a folder over the file whose name has an ID that no item has', async () => {
    const { scriv, docs, before } = await keeping();
    const folder = 'part [11111111-2222-4333-8444-555555555555]';
    write(docs, { [`${folder}/new.md`]: 'New.\n' });
    const ran = await ingest(scriv, path.join(docs, folder, 'new.md'));
    expect(ran.exit).not.toBe(EXIT.done);
    expect(ran.stderr).toContain('which the project does not have');
    expect(await taken(scriv)).toEqual(before);
  });

  it.each([
    ['the file through a link to the folder', 'alias/guide/README.md'],
    ['a link to the file', 'one.md'],
    ['a folder through a link to it', 'part'],
  ])('updates the item of the file where the path is %s', async (_, source) => {
    const { scriv, top, docs, before } = await keeping();
    fs.symlinkSync(docs, path.join(top, 'alias'));
    fs.symlinkSync(path.join(docs, 'guide', 'README.md'), path.join(top, 'one.md'));
    fs.symlinkSync(path.join(docs, 'guide'), path.join(top, 'part'));
    write(docs, { 'guide/README.md': 'Other words.\n' });
    expect((await ingest(scriv, path.join(top, source))).exit).toBe(EXIT.done);
    expect(await taken(scriv)).toEqual(before);
    expect(await wordsIn(scriv)).toEqual([
      ['guide/README.md', ['Other words.']],
      ['README.md', ['Top.']],
    ]);
  });

  it('gives a link in the folder its own path, wherever it leads', async () => {
    const { scriv, top, docs } = await keeping();
    write(top, { 'other/README.md': 'Others.\n' });
    fs.symlinkSync(path.join(top, 'other', 'README.md'), path.join(docs, 'guide', 'x.md'));
    expect((await ingest(scriv, path.join(docs, 'guide', 'x.md'))).exit).toBe(EXIT.done);
    expect(await wordsIn(scriv)).toEqual([
      ['guide/README.md', ['Guide.']],
      ['guide/x.md', ['Others.']],
      ['README.md', ['Top.']],
    ]);
  });

  it.each([
    ['a file with the path of one there', 'other/README.md', false],
    ['a folder', 'other', false],
    ['a file, where the folder went', 'other/README.md', true],
  ])('stops at %s from another place, and changes nothing', async (_, source, goes) => {
    const { scriv, top, docs } = await keeping();
    write(top, { 'other/README.md': 'Others.\n' });
    if (goes) {
      fs.rmSync(docs, { recursive: true });
    }
    const before = held(scriv);
    const ran = await ingest(scriv, path.join(top, source));
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain(`the folder of Markdown files that the project keeps, ${docs}.`);
    expect(held(scriv)).toEqual(before);
  });

  it('says that a file is not there, wherever it is', async () => {
    const { scriv, top } = await keeping();
    expect((await ingest(scriv, path.join(top, 'gone.md'))).exit).toBe(EXIT.notFound);
  });
});

describe('item ingest by the rules of the Source step', () => {
  it('takes each file in with the section type of its rules, and renames nothing', async () => {
    const { scriv, docs } = await opened(
      {
        rules: {
          reference: REFERENCE,
          one: { match: 'path', pattern: onlyFilePattern('a [b].md'), sectionType: 'T-SECTION' },
        },
        ignore: ['README.md'],
      },
      {
        'a b.md': 'Other words.\n',
        'README.md': 'Read me.\n',
        'reference/api.md': 'The calls.\n',
      },
    );
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stdout).not.toContain('section type');
    expect(await taken(scriv)).toEqual([
      ['a b', 'a b.md', undefined],
      ['reference', 'reference', undefined],
      ['api', 'reference/api.md', 'T-HEADING'],
    ]);
    expect(Object.keys(held(docs)).toSorted()).toEqual(['README.md', 'a b.md', 'reference/api.md']);
  });

  it('updates the same items in a second ingest, by the same rules', async () => {
    const { scriv, docs } = await opened(
      {
        rules: {
          one: { match: 'path', pattern: onlyFilePattern('a.md'), sectionType: 'T-HEADING' },
        },
      },
      { 'a.md': 'First.\n', 'b.md': 'Second.\n' },
    );
    await ingest(scriv, docs);
    const before = await taken(scriv);
    expect(before).toEqual([
      ['a', 'a.md', 'T-HEADING'],
      ['b', 'b.md', undefined],
    ]);
    write(docs, { 'a.md': 'Changed.\n' });
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await taken(scriv)).toEqual(before);
  });

  it('prints the classes with --dry-run, and writes nothing', async () => {
    const { scriv, docs } = await opened(
      { rules: { reference: REFERENCE } },
      { 'guide.md': 'Plain words.\n', 'reference/api.md': 'The calls.\n' },
    );
    const before = held(scriv);
    const ran = await ingest(scriv, docs, '--dry-run');
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stdout).toContain(
      [
        'guide.md: Section, the first of the section types that fit alike: Heading, Section',
        'reference/api.md: Heading, by the rule reference (path reference/*.md)',
        'Files that more than one section type fits:',
        '  guide.md: Heading, Section',
        '',
      ].join('\n'),
    );
    expect(ran.stderr).toContain('The command wrote nothing');
    expect(held(scriv)).toEqual(before);
  });

  it('lists each kind of change with --dry-run, with its files and a place before and after', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'list.md': '- One\n', 'wrap.md': 'One line\nand more.\n' },
    );
    const { stdout } = await ingest(scriv, docs, '--dry-run');
    expect(stdout).toContain('How files change when they come in');
    expect(stdout).toContain(
      '  1 file: The items of a list get another mark or indent. A bullet becomes a star. The meaning stays the same.\n    In list.md:\n    - - One\n    + * One',
    );
    const json = await ingest(scriv, docs, '--dry-run', '--json');
    expect(JSON.parse(json.stdout).classification.changedKinds).toContainEqual(
      expect.objectContaining({ kind: 'items', files: ['list.md'], keepsMeaning: true }),
    );
  });

  it.each([
    ['text of the layout', { prefix: '::: note\n\n' }, '::: note\n\n', '::: note'],
    ['text of the layout at the end of a line', { suffix: ' (end)' }, ' (end)', '(end)'],
  ])(
    'names with --dry-run what the file lacks and the compile writes, as a real run does: %s',
    async (_, around, lost, words) => {
      const { scriv, docs } = await opened(
        { rules: {} },
        { 'a.md': 'First.\n\nMore.\n' },
        { fixture: { compile: undefined } },
      );
      await ingest(scriv, docs);
      const project = await openProject(scriv);
      const [format] = await listFormats(project);
      const design = readFormatDesign(format!);
      const layouts = design.layouts.map((each) => ({ ...each, titles: false, ...around }));
      await setFormatDesign(project, format!, { ...design, layouts });
      await saveProject(project, { formats: [format!] });
      const { files } = await compileFiles(await readModel(await openProject(scriv)), 'targetfile');
      const was = files.find(({ name }) => name === 'a.md')!.text;
      expect(was).toContain(lost);
      write(docs, { 'a.md': was.replace(lost, '') });
      const dry = await ingest(scriv, docs, '--dry-run');
      const real = await ingest(scriv, docs);
      const line = new RegExp(
        `^ {2}a\\.md: the file lacks "${words.replaceAll(/[()]/g, String.raw`\$&`)}" beside "a" .*$`,
        'gm',
      );
      const said = (ran: typeof dry) => `${ran.stdout}${ran.stderr}`.match(line);
      expect(said(dry)).toHaveLength(1);
      expect(said(dry)).toEqual(said(real));
      expect(dry.exit).toBe(real.exit);
    },
  );

  it('says with --dry-run how most files write lists, and the options that keep it', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': '- One\n  - Two\n', 'b.md': '- One\n', 'c.md': '* One\n' },
    );
    const asIs = await ingest(scriv, docs, '--dry-run');
    expect(asIs.stdout).toContain(
      'To write them as the files have them, give the compile these options: --list-mark - --list-indent marker\n',
    );
    const options = ['--list-mark', '-', '--list-indent', 'marker'];
    const kept = await ingest(scriv, docs, '--dry-run', ...options);
    expect(kept.stdout).toContain(
      'The compile writes lists and tables as the files have them: --list-mark - --list-indent marker\n',
    );
    const plain = await ingest(scriv, docs, '--dry-run', '--json');
    expect(JSON.parse(plain.stdout)).toMatchObject({
      classification: {
        markdownStyle: { files: { listMark: '-' }, compile: { listMark: '*' } },
      },
    });
  });

  it('says that no option writes the usual marks, where only the command line gives others', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': '* One\n' });
    const { stdout } = await ingest(scriv, docs, '--dry-run', '--list-mark', '-');
    expect(stdout).toContain('give the compile these options: none\n');
    expect((await ingest(scriv, docs, '--dry-run')).stdout).not.toContain('lists and tables');
  });

  it('goes by the style of the files where the order takes it, unless an option says else', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': '- One\n' });
    heard.set(scriv, []);
    const { stdout } = await ingest(scriv, docs, '--dry-run');
    expect(stdout).toContain('as the files have them: --list-mark -\n');
    const { looksAroundCode: _, ...usual } = SCRIVENER_STYLE;
    expect(heard.get(scriv)).toEqual([
      { ...usual, listMark: '-', listNumbers: 'own', tablesApart: true },
    ]);
    const other = await ingest(scriv, docs, '--dry-run', '--list-mark', '+');
    expect(other.stdout).toContain('otherwise than most files');
  });

  it('gives the same with --json', async () => {
    const { scriv, docs } = await opened(
      { rules: { reference: REFERENCE }, ignore: ['draft.md'] },
      { 'draft.md': 'Draft.\n', 'guide.md': 'Plain.\n', 'reference/api.md': 'The calls.\n' },
    );
    const ran = await ingest(scriv, docs, '--dry-run', '--json');
    const fits = [
      { id: 'T-HEADING', name: 'Heading' },
      { id: 'T-SECTION', name: 'Section' },
    ];
    expect(JSON.parse(ran.stdout)).toMatchObject({
      dryRun: true,
      classification: {
        files: [
          { file: 'guide.md', sections: [{ by: 'layouts-alike', fits }] },
          {
            file: 'reference/api.md',
            sections: [
              { by: 'rules', sectionType: fits[0], rules: [{ id: 'reference', ...REFERENCE }] },
            ],
          },
        ],
        unmatched: [],
        severalFit: [{ file: 'guide.md', fits }],
        ignored: ['draft.md'],
      },
    });
  });

  it('prints the classes and why the ingest stops, and fails, where a file cannot come in', async () => {
    const { top, scriv, docs } = await opened({ rules: {} }, { 'raw.md': '<div>Raw</div>\n' });
    // A format outside the project is not the ingest's to change.
    const outside = path.join(top, 'Outside.scrformat');
    fs.copyFileSync(formatFile(scriv), outside);
    const options = ['--format', outside];
    const ran = await ingest(scriv, docs, '--dry-run', ...options);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stdout).toContain(
      'Text that no rule matches:\n  raw.md: html: "<div>Raw</div>" - A project has no form for HTML or MDX.\n',
    );
    expect(ran.stderr).toContain('raw.md: ');
    const json = await ingest(scriv, docs, '--dry-run', '--json', ...options);
    expect(json.exit).toBe(EXIT.failed);
    expect(JSON.parse(json.stdout)).toMatchObject({
      classification: {
        unmatched: [{ file: 'raw.md', kind: 'html', text: '<div>Raw</div>', why: 'html' }],
      },
      written: [],
      warnings: [expect.stringContaining('raw.md: ')],
    });
    const stopped = await ingest(scriv, docs, ...options);
    expect(stopped.exit).toBe(EXIT.failed);
    expect(stopped.stderr).toContain('raw.md: ');
    expect(await taken(scriv)).toEqual([]);
  });

  it('needs a field to keep each path, and takes one by --field', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'Words.\n' },
      {
        fixture: {
          scrivx: ({ customFields }) =>
            void customFields.unshift({ id: 'path', type: 'Text', title: 'Path' }),
        },
      },
    );
    const ran = await ingest(scriv, docs, '--dry-run');
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain('The project has no TargetFile field');
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.failed);
    expect((await ingest(scriv, docs, '--field', 'path')).exit).toBe(EXIT.done);
    expect((await taken(scriv)).map(([title]) => title)).toEqual(['a']);
  });

  it('takes the field of the settings, as by --field, and --field wins over it', async () => {
    const fixture: Partial<FixtureOptions> = {
      scrivx: ({ customFields }) =>
        void customFields.unshift({ id: 'path', type: 'Text', title: 'Path' }),
    };
    const texts = { 'a.md': 'Words.\n' };
    const kept = await opened({ rules: {}, field: 'path' }, texts, { fixture });
    expect((await ingest(kept.scriv, kept.docs)).exit).toBe(EXIT.done);
    const given = await opened({ rules: {} }, texts, { fixture });
    expect((await ingest(given.scriv, given.docs, '--field', 'path')).exit).toBe(EXIT.done);
    expect(await pathsIn(kept.scriv)).toEqual(await pathsIn(given.scriv));
    expect(await pathsIn(kept.scriv)).toEqual([['a', 'a.md']]);
    const wrong = await opened({ rules: {}, field: 'gone' }, texts, { fixture });
    expect((await ingest(wrong.scriv, wrong.docs, '--field', 'path')).exit).toBe(EXIT.done);
    expect(await pathsIn(wrong.scriv)).toEqual([['a', 'a.md']]);
  });

  it('gives each kind of text the style of the mapping of the settings, as by --mapping', async () => {
    const kept = await opened({ rules: {}, mapping: { quote: 'Marked' } }, QUOTED, NO_QUOTE_STYLE);
    await ingest(kept.scriv, kept.docs);
    const given = await opened({ rules: {} }, QUOTED, NO_QUOTE_STYLE);
    const file = path.join(given.top, 'mapping.json');
    fs.writeFileSync(file, JSON.stringify({ quote: 'Marked' }));
    await ingest(given.scriv, given.docs, '--mapping', file);
    const plain = await opened({ rules: {} }, QUOTED, NO_QUOTE_STYLE);
    await ingest(plain.scriv, plain.docs);
    expect(await stylesIn(given.scriv)).toEqual(['Marked']);
    expect(await stylesIn(kept.scriv)).toEqual(['Marked']);
    expect(await stylesIn(plain.scriv)).toEqual(['Block Quote']);
  });

  it('takes --mapping over the mapping of the settings', async () => {
    const kept = await opened({ rules: {}, mapping: { quote: 'Marked' } }, QUOTED, NO_QUOTE_STYLE);
    const file = path.join(kept.top, 'mapping.json');
    fs.writeFileSync(file, JSON.stringify({ quote: 'Block Quote' }));
    await ingest(kept.scriv, kept.docs, '--mapping', file);
    expect(await stylesIn(kept.scriv)).toEqual(['Block Quote']);
  });

  it('makes an item of each section of a file, each with its section type', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'mixed.md': '[Intro]\nwords\n\n::: {file="mixed.md"}\n\nmore\n\n:::\n' },
      { fixture: { compile: () => undefined } },
    );
    const ran = await ingest(scriv, docs, '--dry-run');
    expect(ran.stdout).toContain('mixed.md, section 1: Heading, by its layout\n');
    expect(ran.stdout).toContain('mixed.md, section 2: Section, by its layout\n');
    await ingest(scriv, docs);
    expect(await taken(scriv)).toEqual([
      ['Intro', 'mixed.md', 'T-HEADING'],
      [undefined, 'mixed.md', 'T-SECTION'],
    ]);
  });

  it('gives the section type to the first item outside the Trash that keeps the file', async () => {
    const custom = { targetfile: 'a.md' };
    const { scriv, docs } = await opened(
      { rules: { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } } },
      { 'a.md': 'Words.\n' },
      {
        fixture: {
          items: [
            {
              id: 'NOTES',
              type: 'Folder',
              title: 'Notes',
              children: [
                { id: 'A', title: 'a', custom, text: 'Words.' },
                { id: 'B', title: 'b', custom },
              ],
            },
          ],
          topLevel: [
            {
              type: 'TrashFolder',
              title: 'Trash',
              id: 'TRASH',
              children: [{ id: 'G', title: 'g', custom }],
            },
          ],
        },
      },
    );
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await taken(scriv)).toEqual([
      ['a', 'a.md', 'T-HEADING'],
      ['b', 'a.md', undefined],
    ]);
    const { binder } = await openProject(scriv);
    expect(flatten(binder).find(({ id }) => id === 'G')!.metadata?.sectionType?.id).toBeUndefined();
  });

  it('takes one file in, by its name', async () => {
    const { scriv, docs } = await opened(
      { rules: { one: { match: 'path', pattern: 'api.md', sectionType: 'T-HEADING' } } },
      { 'reference/api.md': 'The calls.\n', 'reference/other.md': 'Other.\n' },
    );
    await ingest(scriv, path.join(docs, 'reference/api.md'));
    expect(await taken(scriv)).toEqual([['api', 'api.md', 'T-HEADING']]);
  });

  it('says where a folder holds no Markdown file', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.txt': 'Text.\n' });
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain('The command found no Markdown or MDX file');
  });
});

describe('item ingest by the rules: raw markup', () => {
  const RAW = { 'raw.md': '<div>\n  Raw\n</div>\n' };

  it('names the style for tags that it adds to the compile format', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'One<br>two.\n' });
    const ran = await ingest(scriv, docs, '--dry-run', '--json');
    expect(JSON.parse(ran.stdout)).toMatchObject({
      classification: { tagStyle: { style: 'Inline Markup', format: 'Fixture Format' } },
    });
  });

  it('adds a raw markup style to the compile format where it has none, and says so', async () => {
    const { scriv, docs } = await opened({ rules: {} }, RAW);
    const before = held(scriv);
    const adds =
      'The ingest adds the style "Raw Markup" to the compile format "Fixture Format", which writes its text as it stands.';
    const dry = await ingest(scriv, docs, '--dry-run');
    expect(dry.exit).toBe(EXIT.done);
    expect(dry.stdout).toContain(adds);
    expect(held(scriv)).toEqual(before);
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.done);
    expect(JSON.parse(ran.stdout)).toMatchObject({
      rawStyle: { style: 'Raw Markup', format: 'Fixture Format' },
      leftOut: [],
      warnings: [adds],
    });
    const { styles } = await openProject(scriv);
    expect(styles.filter(({ name }) => name === 'Raw Markup')).toHaveLength(1);
    const { format } = await readModel(await openProject(scriv));
    expect(format.styles.get('Raw Markup')).toMatchObject({ rawMarkup: true, prefix: '' });
  });

  it('adds a style for the HTML tags in a sentence where the format has none, and says so', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'A **bold** H<sub>2</sub>O.\n' });
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.done);
    const report = JSON.parse(ran.stdout);
    expect(report).toMatchObject({
      tagStyle: { style: 'Inline Markup', format: 'Fixture Format' },
      leftOut: [],
    });
    expect(report.warnings).toEqual([expect.stringContaining('the style "Inline Markup"')]);
    const { format } = await readModel(await openProject(scriv));
    expect(format.styles.get('Inline Markup')).toMatchObject({
      characterOnly: true,
      rawMarkup: true,
      prefix: '',
    });
  });

  it('says so of an alert in a project with no rules too', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': '> [!NOTE]\n> One.\n>\n> Two.\n' },
    );
    sources.delete(scriv);
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stderr).toContain(
      'The ingest adds the style "Raw Markup" to the compile format "Fixture Format", which writes its text as it stands.',
    );
    expect(await stylesIn(scriv)).toContain('Raw Markup');
  });

  it('says nothing of a style, and writes no format, where no file needs one', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'Words.\n' });
    const before = fs.readFileSync(formatFile(scriv), 'utf8');
    const ran = await ingest(scriv, docs, '--json');
    expect(JSON.parse(ran.stdout)).not.toHaveProperty('rawStyle');
    expect(fs.readFileSync(formatFile(scriv), 'utf8')).toBe(before);
  });

  it('names what the compile writes otherwise in --dry-run', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'See <$title>.\n' });
    const { stdout } = await ingest(scriv, docs, '--dry-run');
    expect(stdout).toContain(
      'What the compile writes otherwise:\n  a.md: The compile fills in these placeholders: "<$title>".',
    );
  });
});

/** A Draft with no items but Notes, and a folder outside it. */
const outside = (children: ItemSpec[]): Partial<FixtureOptions> => ({
  items: [],
  topLevel: [{ id: 'NOTES', type: 'Folder', title: 'Notes', children }],
});

/** A file of two sections, which the fixture's layouts give two section types. */
const mixed = (words: string) => `[Intro]\n${words}\n\n::: {file="mixed.md"}\n\nmore\n\n:::\n`;

describe('item ingest by the rules: a second ingest', () => {
  it('names a section that went from its file, with why, and keeps its item', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': '[One]\nfirst\n\n[Two]\nsecond\n' },
      { fixture: { compile: () => undefined } },
    );
    await ingest(scriv, docs);
    const before = await taken(scriv);
    expect(before.map(([title]) => title)).toEqual(['One', 'Two']);
    write(docs, { 'a.md': '[One]\nfirst\n' });
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.failed);
    const { leftOut, warnings } = JSON.parse(ran.stdout);
    expect(leftOut).toContainEqual(expect.stringMatching(/^a\.md: .*"Two".*cannot map back: /));
    expect(warnings).toEqual(leftOut);
    expect(await taken(scriv)).toEqual(before);
  });

  it('names a file that the folder lacks, and succeeds, also again', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'One.\n', 'b.md': 'Two.\n' });
    await ingest(scriv, docs);
    fs.rmSync(path.join(docs, 'b.md'));
    for (const _ of ['first', 'second']) {
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.done);
      expect(ran.stderr).toContain(
        'These are no failure:\n  b.md: the folder does not hold this file.',
      );
    }
    const json = await ingest(scriv, docs, '--json');
    expect(json.exit).toBe(EXIT.done);
    expect(JSON.parse(json.stdout)).toMatchObject({
      leftOut: [],
      standing: [expect.stringMatching(/^b\.md: /)],
      warnings: [],
    });
  });

  it('succeeds where a file holds the text of an excluded item, and fails once that part changes', async () => {
    const files = { 'a.md': '[One]\nfirst\n\n[Two]\nsecond\n' };
    const { scriv, docs } = await opened({ rules: {} }, files, {
      fixture: { compile: () => undefined },
    });
    await ingest(scriv, docs);
    const project = await openProject(scriv);
    const two = flatten(project.binder).find(({ title }) => title === 'Two')!;
    setItem(project, two, { include: false });
    await saveProject(project);
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.done);
    expect(JSON.parse(ran.stdout)).toMatchObject({
      leftOut: [],
      standing: [expect.stringContaining(`"Two" [${two.id}]`)],
    });
    write(docs, { 'a.md': `${files['a.md']}\nmore\n` });
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.failed);
  });

  it('says how many items it makes and changes, but not with --quiet', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'One.\n' });
    const line = 'The ingest makes 1 new item, and changes 0.\n';
    expect((await ingest(scriv, docs, '--dry-run', '--quiet')).stderr).not.toContain(line);
    expect((await ingest(scriv, docs)).stderr).toContain(line);
    const again = JSON.parse((await ingest(scriv, docs, '--json')).stdout);
    expect(again).toMatchObject({ newItems: 0, changedItems: 0, titles: [], leftOut: [] });
  });

  it('keeps the section type of each item of a file whose sections take different ones', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'mixed.md': mixed('words') },
      { fixture: { compile: () => undefined } },
    );
    await ingest(scriv, docs);
    const before = await taken(scriv);
    expect(before.map(([, , sectionType]) => sectionType)).toEqual(['T-HEADING', 'T-SECTION']);
    write(docs, { 'mixed.md': mixed('new words') });
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await taken(scriv)).toEqual(before);
  });

  describe('of an item that the project holds', () => {
    const custom = { targetfile: 'a.md' };
    /** The file as the layout of Heading writes it, and that of no other section type. */
    const HEADED = '[Intro]\nwords\n';
    const RULE = { all: { match: 'path', pattern: '*.md', sectionType: 'T-HEADING' } } as const;
    /** A project with the item of `a.md`, which the compile writes, or which stands outside the Draft. */
    const holding = (
      where: 'compiled' | 'outside',
      section: string | undefined,
      rules: SourceSettings['rules'] = {},
    ) => {
      const item = { id: 'A', title: 'Intro', custom, text: 'words', ...(section && { section }) };
      const notes: ItemSpec = { id: 'NOTES', type: 'Folder', title: 'Notes', children: [item] };
      return opened(
        { rules },
        { 'a.md': HEADED },
        {
          fixture: {
            ...(where === 'compiled' ? { items: [notes] } : outside([item])),
            compile: () => undefined,
          },
        },
      );
    };
    it.each([
      ['compiled', 'T-SECTION'],
      ['compiled', undefined],
      ['outside', 'T-SECTION'],
      ['outside', undefined],
    ] as const)(
      'keeps the section type where only a layout gives another: %s, with %s',
      async (where, sectionType) => {
        const { scriv, docs } = await holding(where, sectionType);
        write(docs, { 'new.md': '[New]\nmore\n' });
        const dry = await ingest(scriv, docs, '--dry-run');
        expect(dry.stdout).toContain(
          'a.md: its item keeps its section type, since only the layout of Heading gives one\n',
        );
        expect(dry.stdout).toContain('new.md: Heading, by its layout\n');
        const json = JSON.parse((await ingest(scriv, docs, '--dry-run', '--json')).stdout);
        expect(json.classification.files).toMatchObject([
          { file: 'a.md', sections: [{ by: 'format', keepsItsOwn: true }] },
          { file: 'new.md', sections: [{ by: 'format' }] },
        ]);
        expect(json.classification.files[1].sections[0]).not.toHaveProperty('keepsItsOwn');
        await ingest(scriv, docs);
        expect(await typesIn(scriv)).toEqual({ 'a.md': sectionType, 'new.md': 'T-HEADING' });
      },
    );

    it.each(['compiled', 'outside'] as const)(
      'keeps the section type also where its file changed: %s',
      async (where) => {
        const { scriv, docs } = await holding(where, 'T-SECTION');
        write(docs, { 'a.md': '[Intro]\nnew words\n' });
        await ingest(scriv, docs);
        expect(await typesIn(scriv)).toEqual({ 'a.md': 'T-SECTION' });
      },
    );

    it.each(['compiled', 'outside'] as const)(
      'takes the section type of a rule that matches its file: %s',
      async (where) => {
        const { scriv, docs } = await holding(where, 'T-SECTION', RULE);
        const dry = await ingest(scriv, docs, '--dry-run');
        expect(dry.stdout).toContain('a.md: Heading, by the rule all (path *.md)\n');
        await ingest(scriv, docs);
        expect(await typesIn(scriv)).toEqual({ 'a.md': 'T-HEADING' });
      },
    );

    it('counts no change where the layout gives the type that the item has by its place', async () => {
      const { scriv, docs } = await holding('compiled', undefined);
      write(docs, { 'a.md': '::: {file="a.md"}\n\nwords\n\n:::\n' });
      const dry = JSON.parse((await ingest(scriv, docs, '--dry-run', '--json')).stdout);
      expect(dry).toMatchObject({ newItems: 0, changedItems: 0, leftOut: [] });
      await ingest(scriv, docs);
      expect(await typesIn(scriv)).toEqual({ 'a.md': undefined });
    });

    it('keeps the section type of an item that the name of its file gives', async () => {
      const { scriv, top } = await holding('outside', 'T-SECTION');
      const named = path.join(top, 'named');
      write(named, { 'Intro [A].md': HEADED });
      const dry = await ingest(scriv, named, '--dry-run');
      expect(dry.stdout).toContain('Intro [A].md: its item keeps its section type');
      await ingest(scriv, named);
      expect(await taken(scriv)).toEqual([['Intro', expect.anything(), 'T-SECTION']]);
    });
  });

  it('updates the one item that keeps a path, where the compile does not write it', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'New words.\n' },
      { fixture: outside([{ id: 'A', title: 'a', custom: { targetfile: 'a.md' }, text: 'Old.' }]) },
    );
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await taken(scriv)).toEqual([['a', 'a.md', undefined]]);
    const { files, dir } = await openProject(scriv);
    const text = await files.promises.readFile(path.join(dir, 'Files/Data/A/content.rtf'), 'utf8');
    expect(text).toContain('New words.');
    // The item's text before the ingest stays in a snapshot.
    const kept = held(path.join(scriv, 'Snapshots'));
    expect(Object.values(kept).some((snapshot) => snapshot.includes('Old.'))).toBe(true);
  });

  it('stops, and names the items, where several keep a path that the compile does not write', async () => {
    const custom = { targetfile: 'a.md' };
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'New words.\n' },
      {
        fixture: outside([
          { id: 'A', title: 'a', custom },
          { id: 'B', title: undefined, custom },
        ]),
      },
    );
    const before = held(scriv);
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain('a.md: 2 items keep its path');
    expect(ran.stderr).toContain('"a" [A], "" [B]');
    expect(held(scriv)).toEqual(before);
  });

  it('makes a new item for a file whose path only an item in the Trash keeps', async () => {
    const trashed = { id: 'G', title: 'gone', custom: { targetfile: 'a.md' } };
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'Words.\n' },
      {
        fixture: {
          topLevel: [{ type: 'TrashFolder', title: 'Trash', id: 'TRASH', children: [trashed] }],
        },
      },
    );
    await ingest(scriv, docs);
    expect(await taken(scriv)).toEqual([['a', 'a.md', undefined]]);
  });

  it.each([
    [
      'holds nothing else',
      'Words.\n',
      [],
      'it holds the text of "gone" [G], which is in the Trash.',
    ],
    ['holds new text', 'Words.\n\nMore.\n', ['a'], '"Words." stays in the Trash, in "gone" [G].'],
  ])(
    'adds no text of an item in the Trash again, where the file %s',
    async (_, file, titles, line) => {
      const trashed = { id: 'G', title: 'gone', custom: { targetfile: 'a.md' }, text: 'Words.' };
      const { scriv, docs } = await opened(
        { rules: {} },
        { 'a.md': file },
        {
          fixture: {
            topLevel: [{ type: 'TrashFolder', title: 'Trash', id: 'TRASH', children: [trashed] }],
          },
        },
      );
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.done);
      expect(`${ran.stdout}${ran.stderr}`).toContain(`a.md: ${line}`);
      expect((await taken(scriv)).map(([title]) => title)).toEqual(titles);
    },
  );
});

describe('item ingest by the rules, in a git repository', () => {
  it('leaves out the .git folder and what git ignores', async () => {
    const { top, scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'Words.\n', 'built/b.md': 'Built.\n', '.git/c.md': 'Git.\n', 'd.txt': 'Text.\n' },
      { repository: true },
    );
    write(top, { '.gitignore': 'built/\n' });
    fs.rmSync(path.join(docs, '.git'), { recursive: true });
    await ingest(scriv, docs);
    expect(await taken(scriv)).toEqual([['a', 'a.md', undefined]]);
  });

  it('leaves out each file that is not in UTF-8, with its reason, and takes the others in', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': 'Words.\n' });
    fs.writeFileSync(path.join(docs, 'old.md'), Buffer.from('Café.\n', 'latin1'));
    fs.writeFileSync(path.join(docs, 'wide.md'), Buffer.from('\uFEFFWords.\n', 'utf16le'));
    const lines = [
      'old.md: the file stays out, since it is not in UTF-8. Save it in UTF-8, then take it in again.',
      'wide.md: the file stays out, since it is in UTF-16, not in UTF-8. Save it in UTF-8, then take it in again.',
    ];
    const dry = await ingest(scriv, docs, '--dry-run');
    expect(dry.exit).toBe(EXIT.failed);
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.failed);
    for (const line of lines) {
      expect(dry.stderr).toContain(line);
      expect(ran.stderr).toContain(line);
    }
    expect(await taken(scriv)).toEqual([['a', 'a.md', undefined]]);
  });

  it('keeps the item of a file that is no longer in UTF-8 as it was', async () => {
    const { scriv, docs } = await opened(
      { rules: {} },
      { 'a.md': 'First.\n', 'b.md': 'Second.\n' },
    );
    await ingest(scriv, docs);
    const before = held(path.join(scriv, 'Files', 'Data'));
    fs.writeFileSync(path.join(docs, 'a.md'), Buffer.from('Café.\n', 'latin1'));
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.failed);
    expect(ran.stderr).toContain('a.md: the file stays out, since it is not in UTF-8.');
    expect(ran.stdout).not.toContain('does not hold this file');
    expect(held(path.join(scriv, 'Files', 'Data'))).toEqual(before);
  });

  it('takes in a file that starts with the byte order mark of UTF-8, without the mark', async () => {
    const { scriv, docs } = await opened({ rules: {} }, { 'a.md': '\uFEFFWords.\n' });
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    const { project, documents } = await readModel(await openProject(scriv));
    const [item] = await under(scriv);
    const read = readParagraphs(project, await documents.promises.text(item!.id));
    expect(read.flatMap(({ text }) => text.map((piece) => piece.text))).toEqual(['Words.']);
  });

  it('takes in the top of the repository, without its .git folder', async () => {
    const { top, scriv } = await opened(
      { rules: {} },
      { 'a.md': 'Words.\n' },
      { repository: true },
    );
    write(top, { '.git/c.md': 'Git.\n' });
    await ingest(scriv, top);
    expect(await taken(scriv)).toEqual([
      ['docs', 'docs', undefined],
      ['a', 'docs/a.md', undefined],
    ]);
  });

  it.each(['docs/', 'docs/inner/'])('refuses a folder that %s of git ignores', async (pattern) => {
    const { top, scriv, docs } = await opened(
      { rules: {} },
      { 'inner/a.md': 'Words.\n' },
      { repository: true },
    );
    write(top, { '.gitignore': `${pattern}\n` });
    const ran = await ingest(scriv, path.join(docs, 'inner'));
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain('git ignores the folder');
  });
});

/** A paragraph of ten lines, which git's likeness counts line by line. */
const TEN = Array.from({ length: 10 }, (_, at) => `Line number ${at + 1} of the file.\n`).join('');

/** TEN with one line changed, which is like it by git's default. */
const TEN_CHANGED = TEN.replace('number 7', 'number seven');

/** Ten lines of text, each a paragraph, so that a change to one maps back. */
const PARAGRAPHS = TEN.replaceAll('\n', '\n\n');

/** The Source step's settings that pair moved files by the files on the disk. */
const ON_DISK: SourceSettings = { rules: {}, movedFiles: { compareWith: 'working-tree' } };

/** Each item under Notes, by its ID, with its path and its text. */
async function itemsIn(scriv: string) {
  const { project, documents } = await readModel(await openProject(scriv));
  const items = await under(scriv);
  const texts = await Promise.all(items.map(({ id }) => documents.promises.text(id)));
  return items.map(({ id, metadata }, at) => ({
    id,
    path: metadata?.custom.targetfile,
    text: readParagraphs(project, texts[at]!)
      .map(({ text }) => text.map((piece) => piece.text).join(''))
      .join('\n'),
  }));
}

/** Moves a file of the folder on the disk, with other text where it is given. */
function move(docs: string, from: string, to: string, text?: string): void {
  fs.mkdirSync(path.dirname(path.join(docs, to)), { recursive: true });
  fs.renameSync(path.join(docs, from), path.join(docs, to));
  if (text !== undefined) {
    fs.writeFileSync(path.join(docs, to), text);
  }
}

/** Puts a move that the disk holds in the index, as `git add` of both paths does. */
async function stageMove(top: string, from: string, to: string): Promise<void> {
  await remove({ fs: { promises }, dir: top, filepath: from });
  await stage(top, to);
}

/** A project that took the files in, and a git repository that holds both at its last commit. */
async function committed(
  settings: SourceSettings,
  texts: Record<string, string>,
  fixture: Partial<FixtureOptions> = {},
) {
  const made = await opened(settings, texts, { repository: true, fixture });
  await ingest(made.scriv, made.docs);
  await stage(made.top, '.');
  await commitFiles(made.top, {}, 'The project and its files');
  return { ...made, before: await itemsIn(made.scriv) };
}

/** Items under Notes, each with its TargetFile. */
const holding = (...children: ItemSpec[]): Partial<FixtureOptions> => ({
  items: [{ id: 'NOTES', type: 'Folder', title: 'Notes', children }],
});

/** Two files alike that moved, so that each can have the other's name. */
async function twoMoved() {
  const made = await committed(ON_DISK, { 'a.md': TEN, 'b.md': TEN });
  move(made.docs, 'a.md', 'guide/a.md');
  move(made.docs, 'b.md', 'guide/b.md');
  return made;
}

/** Where the link of each item under Notes goes. */
async function linksIn(scriv: string) {
  const { documents } = await readModel(await openProject(scriv));
  const texts = await Promise.all(['A', 'C'].map((id) => documents.promises.text(id)));
  return texts.map((text) => /HYPERLINK \\*"([^"\\]*)/.exec(JSON.stringify(text))?.[1]);
}

const pathsOf = async (scriv: string) => (await itemsIn(scriv)).map(({ path: at }) => at);

describe('item ingest by the rules: a moved file', () => {
  const QUESTION =
    'a.md went from the folder, and b.md came with other text. The two are alike by the settings of moved files. Is b.md the file a.md, which moved?\n' +
    '  1. Yes, it is one file that moved. Its items take the new path and the new text.\n' +
    '  2. No, it is a new file. It makes new items, and the items of a.md stay.\n' +
    '  3. Leave it, and change neither.\n[1-3] ';
  const LEFT =
    'b.md: it can be a.md, moved and changed. So the file stays out, and the items of a.md stay as they are.';

  it('pairs a file with the same bytes, asks nothing, and keeps its items', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md');
    atTerminal(true);
    const dry = await ingest(scriv, docs, '--dry-run', '--json');
    const { id } = before[0]!;
    expect(JSON.parse(dry.stdout)).toMatchObject({
      moved: [{ from: 'a.md', to: 'b.md', items: [id] }],
      leftOut: [],
      standing: [],
      newItems: 0,
    });
    expect(await itemsIn(scriv)).toEqual(before);
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stderr).toContain(
      `b.md: it is a.md, which moved. Its items take the new path: "a" [${id}].`,
    );
    expect(ran.stderr).not.toContain('Is b.md the file');
    expect(await itemsIn(scriv)).toEqual([{ ...before[0], path: 'b.md' }]);
    // The commit still holds the old path, which no item keeps now.
    const again = JSON.parse((await ingest(scriv, docs, '--json')).stdout);
    expect(again).toMatchObject({ moved: [], newItems: 0, changedItems: 0, leftOut: [] });
  });

  it('counts a move once git has it, by default', async () => {
    const { top, scriv, docs, before } = await committed({ rules: {} }, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md');
    const unstaged = await ingest(scriv, docs, '--dry-run', '--json');
    expect(JSON.parse(unstaged.stdout)).toMatchObject({ moved: [], newItems: 1 });
    await stageMove(top, 'docs/a.md', 'docs/b.md');
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await itemsIn(scriv)).toEqual([{ ...before[0], path: 'b.md' }]);
  });

  it('gives the items the new path and the new text, on the answer that the file moved', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': PARAGRAPHS });
    move(docs, 'a.md', 'b.md', PARAGRAPHS.replace('number 7', 'number seven'));
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(QUESTION);
    expect(ran.exit).toBe(EXIT.done);
    const items = await itemsIn(scriv);
    expect(items.map(({ id, path: at }) => [id, at])).toEqual([[before[0]!.id, 'b.md']]);
    expect(items[0]!.text).toContain('number seven');
  });

  it('makes new items on the answer that the file is new, and does not ask again', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    atTerminal(true, '2');
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stderr).toContain('a.md: the folder does not hold this file.');
    const items = await itemsIn(scriv);
    expect(items[0]).toEqual(before[0]);
    expect(items.map(({ path: at }) => at)).toEqual(['a.md', 'b.md']);
    atTerminal(true, '1');
    const again = await ingest(scriv, docs);
    expect(again.stderr).not.toContain('Is b.md the file');
    expect(await itemsIn(scriv)).toEqual(items);
  });

  it.each([
    ['on the answer to leave it', true, ['3'], [], 'again, and pick another answer'],
    ['on an empty answer', true, [''], [], 'again, and pick another answer'],
    ['on Ctrl+D', true, [], [], 'again, and pick another answer'],
    ['with --no-input', true, ['1'], ['--no-input'], 'in a terminal, without --no-input'],
    ['with no terminal', false, ['1'], [], 'in a terminal'],
    ['with --dry-run', true, ['1'], ['--dry-run'], 'in a terminal, without --dry-run'],
  ])('changes neither side %s, and says what to do', async (_, tty, lines, more, how) => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    write(docs, { 'c.md': 'New words.\n' });
    atTerminal(tty, ...lines);
    const ran = await ingest(scriv, docs, ...more);
    expect(ran.stderr.includes(QUESTION)).toBe(tty && more.length === 0);
    expect(ran.stderr).toContain(`${LEFT} To say which it is, run the command ${how}.`);
    expect(ran.exit).toBe(EXIT.failed);
    const saved = more.includes('--dry-run') ? [] : ['c.md'];
    const items = await itemsIn(scriv);
    expect(items[0]).toEqual(before[0]);
    expect(items.map(({ path: at }) => at)).toEqual(['a.md', ...saved]);
  });

  it('changes nothing where the one file that comes in stays out', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    for (const source of [docs, path.join(docs, 'b.md')]) {
      const ran = await ingest(scriv, source);
      expect(ran.stderr).toContain(LEFT);
      expect(ran.exit).toBe(EXIT.failed);
    }
    expect(await itemsIn(scriv)).toEqual(before);
  });

  it('stops on Ctrl+C at the question, and saves nothing', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    write(docs, { 'c.md': 'New words.\n' });
    typed(true).write('\u0003');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain('Nothing changed, because Ctrl+C stopped the command');
    expect(ran.exit).toBe(EXIT.failed);
    expect(await itemsIn(scriv)).toEqual(before);
  });

  it('takes a file in as new where the settings pair none, and names the file that went', async () => {
    const settings: SourceSettings = {
      rules: {},
      movedFiles: { compareWith: 'working-tree', likeness: 100 },
    };
    const { scriv, docs, before } = await committed(settings, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).not.toContain('Is b.md the file');
    expect(ran.stderr).toContain('a.md: the folder does not hold this file.');
    expect(ran.exit).toBe(EXIT.done);
    const items = await itemsIn(scriv);
    expect(items[0]).toEqual(before[0]);
    expect(items.map(({ path: at }) => at)).toEqual(['a.md', 'b.md']);
  });

  it.each([
    ['in no git repository', false],
    ['in a git repository with no commit', true],
  ])('pairs no file %s, and says nothing of it', async (_, repository) => {
    const { scriv, docs } = await opened(ON_DISK, { 'a.md': TEN }, { repository });
    await ingest(scriv, docs);
    move(docs, 'a.md', 'b.md');
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.exit).toBe(EXIT.done);
    expect(JSON.parse(ran.stdout)).toMatchObject({ moved: [], newItems: 1, warnings: [] });
    expect((await itemsIn(scriv)).map(({ path: at }) => at)).toEqual(['a.md', 'b.md']);
  });

  it('pairs no file that the folder still holds', async () => {
    const { top, scriv, docs } = await committed({ rules: {} }, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md');
    await stageMove(top, 'docs/a.md', 'docs/b.md');
    write(docs, { 'a.md': TEN });
    const ran = await ingest(scriv, docs, '--json');
    expect(JSON.parse(ran.stdout)).toMatchObject({ moved: [], newItems: 1, standing: [] });
  });

  it('pairs no file that no item keeps', async () => {
    const { top, scriv, docs } = await opened(ON_DISK, { 'a.md': TEN }, { repository: true });
    await stage(top, '.');
    await commitFiles(top, {}, 'The files');
    move(docs, 'a.md', 'b.md', TEN_CHANGED);
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs, '--json');
    expect(ran.stderr).toBe('');
    expect(JSON.parse(ran.stdout)).toMatchObject({ moved: [], newItems: 1 });
  });

  it('makes no folder for a file that moved, and keeps its item in its place', async () => {
    const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'guide/deep/b.md');
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await itemsIn(scriv)).toEqual([{ ...before[0], path: 'guide/deep/b.md' }]);
  });

  it('moves each item that keeps the path, also one that the compile leaves out', async () => {
    const custom = { targetfile: 'a.md' };
    const { scriv, docs } = await committed(
      ON_DISK,
      { 'a.md': 'One.\n\nTwo.\n' },
      holding(
        { id: 'A', title: 'One', custom, text: 'One.' },
        { id: 'B', custom, text: 'Two.', include: false },
      ),
    );
    move(docs, 'a.md', 'b.md');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain('Its items take the new path: "One" [A], "" [B].');
    expect((await itemsIn(scriv)).map(({ id, path: at }) => [id, at])).toEqual([
      ['A', 'b.md'],
      ['B', 'b.md'],
    ]);
  });

  describe('of an item whose TargetFile names a folder', () => {
    const one = holding({
      id: 'A',
      title: 'One',
      custom: { targetfile: 'guide' },
      text: 'Words.',
    });

    it('gives the item the new folder', async () => {
      const { scriv, docs } = await committed(ON_DISK, { 'guide/one.md': 'Words.\n' }, one);
      move(docs, 'guide/one.md', 'manual/one.md');
      expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
      expect(await itemsIn(scriv)).toEqual([{ id: 'A', path: 'manual', text: 'Words.' }]);
    });

    it('leaves the file out where the title cannot give its new name', async () => {
      const { scriv, docs } = await committed(ON_DISK, { 'guide/one.md': 'Words.\n' }, one);
      move(docs, 'guide/one.md', 'guide/two.md');
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.failed);
      expect(ran.stderr).toContain(
        'guide/two.md: it is guide/one.md, which moved, but the item "One" [A] can\'t take the new path. So the file stays out, and its items stay as they are. The TargetFile "guide" names a folder',
      );
      expect(await itemsIn(scriv)).toEqual([{ id: 'A', path: 'guide', text: 'Words.' }]);
    });
  });

  it('asks about a staged move that the disk holds other text of', async () => {
    const { top, scriv, docs, before } = await committed({ rules: {} }, { 'a.md': PARAGRAPHS });
    move(docs, 'a.md', 'b.md');
    await stageMove(top, 'docs/a.md', 'docs/b.md');
    write(docs, { 'b.md': PARAGRAPHS.replace('number 7', 'number seven') });
    const out = await ingest(scriv, docs);
    expect(out.stderr).toContain(LEFT);
    expect(out.exit).toBe(EXIT.failed);
    expect(await itemsIn(scriv)).toEqual(before);
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(QUESTION);
    expect(ran.exit).toBe(EXIT.done);
    expect((await itemsIn(scriv))[0]!.text).toContain('number seven');
  });

  describe('with the same bytes as another', () => {
    const ASKED =
      "guide/a.md came with the text of a.md and b.md, which went from the folder. More than one file holds that text, so the command can't tell which one moved. Each file that went is one new file at most. Is guide/a.md one of them?\n" +
      '  1. Yes, it is a.md, which moved. Its items take the new path.\n' +
      '  2. Yes, it is b.md, which moved. Its items take the new path.\n' +
      '  3. No, it is a new file. It makes new items, and the items of a.md and b.md stay.\n' +
      '  4. Leave it, and change neither.\n[1-4] ';

    it('asks which file each one is, where two alike can swap names', async () => {
      const { scriv, docs, before } = await twoMoved();
      atTerminal(true, '2', '1');
      const ran = await ingest(scriv, docs);
      expect(ran.stderr).toContain(ASKED);
      expect(ran.exit).toBe(EXIT.done);
      expect(await itemsIn(scriv)).toEqual([
        { ...before[0], path: 'guide/b.md' },
        { ...before[1], path: 'guide/a.md' },
      ]);
    });

    it('leaves them out with no terminal, and changes nothing', async () => {
      const { scriv, docs, before } = await twoMoved();
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.failed);
      for (const file of ['guide/a.md', 'guide/b.md']) {
        expect(ran.stderr).toContain(
          `${file}: it can be a.md or b.md, moved. So the file stays out, and the items of a.md and b.md stay as they are. To say which it is, run the command in a terminal.`,
        );
      }
      expect(await itemsIn(scriv)).toEqual(before);
    });

    it('asks which of two copies is the file that went', async () => {
      const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
      move(docs, 'a.md', 'b.md');
      write(docs, { 'c.md': TEN });
      expect((await ingest(scriv, docs)).exit).toBe(EXIT.failed);
      expect(await itemsIn(scriv)).toEqual(before);
      atTerminal(true, '2', '1');
      const ran = await ingest(scriv, docs);
      expect(ran.stderr).toContain('Is b.md the file a.md?');
      expect(ran.exit).toBe(EXIT.done);
      const items = await itemsIn(scriv);
      expect(items[0]).toEqual({ ...before[0], path: 'c.md' });
      expect(items.map(({ path: at }) => at)).toEqual(['c.md', 'b.md']);
    });

    it('asks no more once a copy is the file that went', async () => {
      const { scriv, docs, before } = await committed(ON_DISK, { 'a.md': TEN });
      move(docs, 'a.md', 'b.md');
      write(docs, { 'c.md': TEN });
      atTerminal(true, '1', '1');
      const ran = await ingest(scriv, docs);
      expect(ran.stderr).not.toContain('c.md came with');
      expect(ran.exit).toBe(EXIT.done);
      const items = await itemsIn(scriv);
      expect(items[0]).toEqual({ ...before[0], path: 'b.md' });
      expect(items.map(({ path: at }) => at)).toEqual(['b.md', 'c.md']);
    });
  });

  describe('with links between the files', () => {
    const MORE = 'These words are the rest of the text of the file.';
    const LINKED: Partial<FixtureOptions> = {
      ...holding(
        {
          id: 'A',
          title: 'One',
          custom: { targetfile: 'a.md' },
          text: `Go ${linkTo('C', 'to c')} now.${PARA}${MORE}`,
        },
        {
          id: 'C',
          title: 'Two',
          custom: { targetfile: 'c.md' },
          text: `See ${linkTo('A', 'the a')} here.`,
        },
        { id: 'D', title: 'Three', custom: { targetfile: 'not-here.md' }, text: 'No file.' },
      ),
      compile: (settings, ...rest) => {
        alike(settings, ...rest);
        LINKS(settings);
      },
    };
    const FILES = { 'a.md': `Go [to c](c.md) now.\n\n${MORE}`, 'c.md': 'See [the a](a.md) here.' };

    const KEPT = ['scrivlnk://C', 'scrivlnk://A'];

    it('keeps each link to an item, in the moved file and in one that links to it', async () => {
      const { scriv, docs } = await committed(ON_DISK, FILES, LINKED);
      expect(await linksIn(scriv)).toEqual(KEPT);
      move(docs, 'a.md', 'guide/a.md');
      for (const changedItems of [0, 0]) {
        const ran = await ingest(scriv, docs, '--json');
        expect(ran.exit).toBe(EXIT.done);
        expect(JSON.parse(ran.stdout)).toMatchObject({ changedItems, leftOut: [] });
        expect(await linksIn(scriv)).toEqual(KEPT);
      }
    });

    it('keeps each link that the files hold with the new address', async () => {
      const { scriv, docs } = await committed(ON_DISK, FILES, LINKED);
      move(docs, 'a.md', 'guide/a.md', `Go [to c](../c.md) now.\n\n${MORE}`);
      write(docs, { 'c.md': 'See [the a](guide/a.md) here.' });
      atTerminal(true, '1');
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.done);
      expect(await linksIn(scriv)).toEqual(KEPT);
    });

    it('takes a change beside a link in, and keeps the link', async () => {
      const { scriv, docs } = await committed(ON_DISK, FILES, LINKED);
      move(docs, 'a.md', 'guide/a.md');
      write(docs, { 'c.md': 'See [the a](a.md) over there.' });
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.done);
      expect(await linksIn(scriv)).toEqual(KEPT);
      expect((await itemsIn(scriv))[1]!.text).toBe('See the a over there.');
    });
  });

  describe('in a folder that the project has an item for', () => {
    const TWO = { 'guide/a.md': 'Alpha words.\n', 'guide/in/b.md': 'Beta words.\n' };

    it('moves the folder item too, where every file of it moved to one folder', async () => {
      const { scriv, docs, before } = await committed(ON_DISK, TWO);
      expect(before.map(({ path: at }) => at)).toEqual([
        'guide',
        'guide/a.md',
        'guide/in',
        'guide/in/b.md',
      ]);
      move(docs, 'guide/a.md', 'manual/a.md');
      move(docs, 'guide/in/b.md', 'manual/in/b.md');
      write(docs, { 'manual/new.md': 'New words.\n' });
      const ran = await ingest(scriv, docs);
      expect(ran.exit).toBe(EXIT.done);
      expect(ran.stderr).toContain('manual: it is guide, which moved.');
      expect(await pathsOf(scriv)).toEqual([
        'manual',
        'manual/a.md',
        'manual/in',
        'manual/in/b.md',
        'manual/new.md',
      ]);
    });

    it.each([
      [
        'its files went to two folders',
        { 'guide/a.md': 'one/a.md', 'guide/in/b.md': 'two/in/b.md' },
      ],
      ['one of its files stays', { 'guide/a.md': 'one/a.md' }],
      ['its files went to the top folder', { 'guide/a.md': 'a.md', 'guide/in/b.md': 'in/b.md' }],
    ])('keeps the path of the folder item where %s', async (_, moved) => {
      const { scriv, docs } = await committed(ON_DISK, TWO);
      for (const [from, to] of Object.entries(moved)) {
        move(docs, from, to);
      }
      expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
      expect((await pathsOf(scriv))[0]).toBe('guide');
    });
  });

  it('comes in from a folder that the ignore setting matches, as a file of the project', async () => {
    const settings: SourceSettings = { ...ON_DISK, ignore: ['drafts/**'] };
    const { scriv, docs, before } = await committed(settings, { 'a.md': TEN });
    move(docs, 'a.md', 'drafts/a.md');
    write(docs, { 'drafts/new.md': 'New words.\n' });
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await itemsIn(scriv)).toEqual([{ ...before[0], path: 'drafts/a.md' }]);
  });

  it('names a file that is too large to read', async () => {
    const { scriv, docs } = await committed(ON_DISK, { 'a.md': TEN });
    move(docs, 'a.md', 'b.md');
    const video = path.join(docs, 'video.mov');
    fs.writeFileSync(video, 'frames');
    const lstat = disk.lstat.bind(disk);
    vi.spyOn(disk, 'lstat').mockImplementation(async (file) => {
      const stats = await lstat(file);
      return file === video ? Object.assign(stats, { size: MOST_BYTES + 1 }) : stats;
    });
    const ran = await ingest(scriv, docs);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stderr).toContain(
      `${video} is 2 GiB or larger, so the command did not read it to find what moved.`,
    );
  });
});

/** The words of the page and its links, as the project has them. */
async function heldIn(scriv: string) {
  const model = await readModel(await openProject(scriv));
  const [item] = flatten(model.project.binder).filter(({ title }) => title === 'a');
  const pieces = readParagraphs(
    model.project,
    await model.documents.promises.text(item!.id),
  ).flatMap(({ text }) => text);
  return {
    words: pieces.map(({ text }) => text).join(''),
    links: pieces.filter(({ link }) => link).map(({ text }) => text),
  };
}

/** Each paragraph of the item with a link in it, with the link in brackets. */
async function linkedLines(scriv: string): Promise<string[]> {
  const model = await readModel(await openProject(scriv));
  const [item] = flatten(model.project.binder).filter(({ title }) => title === 'a');
  return readParagraphs(model.project, await model.documents.promises.text(item!.id))
    .map(({ text }) => text.map((piece) => (piece.link ? `[${piece.text}]` : piece.text)).join(''))
    .filter((line) => line.includes('['));
}

describe('item ingest by rules: a link that a file has as plain words', () => {
  const PAGE = 'See [one](https://one.test) and [two](https://two.test) now.\n';
  const ASKED =
    'a.md: the project links "two" to https://two.test, and the file has those words with no link.';
  const KEPT = 'a.md: the project keeps the link "two" to https://two.test';

  /** A project that took the page in, with a file that lacks one of its links and has a new word. */
  async function unlinked() {
    const made = await opened({ rules: {} }, { 'a.md': PAGE });
    await ingest(made.scriv, made.docs);
    const text = PAGE.replace('[two](https://two.test)', 'two').replace('now', 'then');
    write(made.docs, { 'a.md': text });
    return made;
  }

  it('goes on the answer that takes it out', async () => {
    const { scriv, docs } = await unlinked();
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(ASKED);
    expect(ran.stderr).not.toContain(KEPT);
    expect(ran.stderr).toContain(
      'the link "two" to https://two.test goes out of the project, as you answered.',
    );
    expect(ran.exit).toBe(EXIT.done);
    expect(await heldIn(scriv)).toEqual({ words: 'See one and two then.', links: ['one'] });
  });

  it.each([
    [['--no-input'], '--no-input'],
    [['--dry-run'], '--dry-run or --no-input'],
  ])('says how to be asked, after %s', async (more, flags) => {
    const { scriv, docs } = await unlinked();
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs, ...more);
    expect(ran.stderr).toContain(
      `To take it out, change the project, or run this again in a terminal without ${flags}, and answer its question.`,
    );
  });

  it('says which of the links with the same words it asks about', async () => {
    const link = '[it](https://it.test)';
    const made = await opened({ rules: {} }, { 'a.md': `Do ${link}, ${link} and ${link} now.\n` });
    await ingest(made.scriv, made.docs);
    write(made.docs, { 'a.md': `Do ${link}, it and ${link} now.\n` });
    atTerminal(true, '2');
    const ran = await ingest(made.scriv, made.docs);
    expect(ran.stderr).toContain(
      'a.md: the project links "it" to https://it.test (link 2 of 3 with these words and this address in the file), and the file has those words with no link.',
    );
  });

  it.each([
    ['on the answer to keep it', true, ['2'], []],
    ['on an empty answer', true, [''], []],
    ['on Ctrl+D', true, [], []],
    ['with --no-input', true, ['1'], ['--no-input']],
    ['with no terminal', false, ['1'], []],
  ])('stays %s, and the other change comes in', async (_, tty, lines, more) => {
    const { scriv, docs } = await unlinked();
    atTerminal(tty, ...lines);
    const ran = await ingest(scriv, docs, ...more);
    expect(ran.stderr.includes(ASKED)).toBe(tty && more.length === 0);
    expect(ran.stderr).toContain(KEPT);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await heldIn(scriv)).toEqual({ words: 'See one and two then.', links: ['one', 'two'] });
  });

  it('asks nothing with --dry-run, and changes nothing', async () => {
    const { scriv, docs } = await unlinked();
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs, '--dry-run', '--json');
    expect(ran.stderr).not.toContain(ASKED);
    expect(JSON.parse(ran.stdout).leftOut).toEqual([expect.stringContaining(KEPT)]);
    expect(await heldIn(scriv)).toEqual({ words: 'See one and two now.', links: ['one', 'two'] });
  });

  it('is named by the next run of the same file too', async () => {
    const { scriv, docs } = await unlinked();
    atTerminal(true, '2');
    await ingest(scriv, docs);
    atTerminal(true, '2');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(ASKED);
    expect(ran.stderr).toContain(KEPT);
    expect(ran.exit).toBe(EXIT.failed);
  });

  it('is asked about no more once the file has it', async () => {
    const { scriv, docs } = await unlinked();
    atTerminal(true, '2');
    await ingest(scriv, docs);
    write(docs, { 'a.md': PAGE.replace('now', 'then') });
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).not.toContain('the project links');
    expect(ran.exit).toBe(EXIT.done);
  });
});

describe('item ingest by rules: a link whose words moved', () => {
  const WAS = 'Go [here](https://a.test) x.\n\nPlain y.\n';
  const NOW = 'Plain y.\n\nCome here now.\n\nStay here then.\n';
  const ASKED = 'a.md: the words of the link "here" to https://a.test moved';
  const PUT = 'a.md: the link "here" to https://a.test goes out of the project';

  /** A project that took a page in, and a file with the link's words at two other places. */
  async function moved(now = NOW) {
    const made = await opened({ rules: {} }, { 'a.md': WAS });
    await ingest(made.scriv, made.docs);
    write(made.docs, { 'a.md': now });
    return made;
  }

  it.each([
    ['goes out on the first answer', '1', []],
    ['goes to the first place', '2', ['Come [here] now.']],
    ['goes to the second place', '3', ['Stay [here] then.']],
  ])('%s', async (_, answer, lines) => {
    const { scriv, docs } = await moved();
    atTerminal(true, answer);
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(ASKED);
    expect(ran.stderr.includes(`${PUT}, as you answered.`)).toBe(answer === '1');
    expect(ran.stderr).not.toContain('does not show which of its words');
    expect(ran.exit).toBe(EXIT.done);
    expect(await linkedLines(scriv)).toEqual(lines);
  });

  it.each([
    ['on the last answer', ['4'], []],
    ['on Ctrl+D', [], []],
    ['with --no-input', ['1'], ['--no-input']],
  ])('goes to no place %s, and the result names it', async (_, lines, more) => {
    const { scriv, docs } = await moved();
    atTerminal(true, ...lines);
    const ran = await ingest(scriv, docs, ...more);
    expect(ran.stderr).toContain(PUT);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await linkedLines(scriv)).toEqual([]);
  });

  it('goes out with no failure, named, where the file has its words no more', async () => {
    const { scriv, docs } = await moved('Plain y.\n');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(
      'These links and comments go out of the project, and are no failure:',
    );
    expect(ran.stderr).toContain('a.md: the link "here" to https://a.test goes out of the project');
    expect(ran.exit).toBe(EXIT.done);
    expect(await linkedLines(scriv)).toEqual([]);
  });
});

describe('item ingest by rules: a link to a file that stays an address', () => {
  const LINE =
    'a.md: the link "it" to b.md#gone stays an address, since no item starts at that heading.';

  it('is named with no failure, in a dry run and in JSON too', async () => {
    const texts = { 'a.md': 'See [it](b.md#gone).\n', 'b.md': 'Text.\n' };
    const { scriv, docs } = await opened({ rules: {} }, texts, { fixture: { compile: LINKS } });
    const json = await ingest(scriv, docs, '--dry-run', '--json');
    expect(JSON.parse(json.stdout).linksPlain).toEqual([LINE]);
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(
      `These links to files are not links to items, and are no failure:\n  ${LINE}`,
    );
    expect(ran.exit).toBe(EXIT.done);
  });
});

/** The files that came in, by the paths of their items. */
const cameIn = async (scriv: string) => (await taken(scriv)).map(([, file]) => file);

/** The ID of the one place that a dry run asks about. */
async function placeId(scriv: string, docs: string): Promise<string> {
  const { stdout } = await ingest(scriv, docs, '--dry-run', '--json');
  return JSON.parse(stdout).questions[0].id;
}

/** A project with a style that writes the mark of a list. */
const OWN_LIST: Partial<FixtureOptions> = {
  styles: [{ name: 'Own', id: 'S-OWN', type: 'Para' }],
  format: (format) => {
    mmd(format);
    format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', paraPrefix: '* ' });
  },
};

describe('item ingest by rules: a place that reads in two ways', () => {
  const LISTED = { 'a.md': '* one\n* two\n', 'b.md': 'Plain.\n' };
  const ASKED =
    'a.md: line 1, "* one", can be a list or paragraphs in the style "Own". The ingest finds no difference in what the compile writes for the two.';
  const OUT = `${ASKED} So the file stays out.`;

  /** Such a project, and a file with such a list. */
  const listed = (texts: Record<string, string> = LISTED) =>
    opened({ rules: {} }, texts, { fixture: OWN_LIST });

  it.each([
    ['a list', '1', []],
    ['the style', '2', ['Own', 'Own']],
  ])('comes in as %s, as the person answers', async (_, answer, styles) => {
    const { scriv, docs } = await listed();
    atTerminal(true, answer);
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(`${ASKED} Which is it?`);
    expect(ran.stderr).not.toContain(OUT);
    expect(ran.exit).toBe(EXIT.done);
    expect(await cameIn(scriv)).toEqual(['a.md', 'b.md']);
    expect(await stylesIn(scriv)).toEqual(styles);
  });

  it.each([
    ['on the answer to leave it', true, ['3'], []],
    ['on an empty answer', true, [''], []],
    ['on Ctrl+D', true, [], []],
    ['with --no-input', true, ['1'], ['--no-input']],
    ['with --json', true, ['1'], ['--json']],
    ['with no terminal', false, ['1'], []],
  ])('keeps its file out %s, and the other file comes in', async (_, tty, lines, more) => {
    const { scriv, docs } = await listed();
    atTerminal(tty, ...lines);
    const ran = await ingest(scriv, docs, ...more);
    expect(ran.stderr.includes('Which is it?')).toBe(tty && more.length === 0);
    expect(`${ran.stderr}${ran.stdout.replaceAll(String.raw`\"`, '"')}`).toContain(OUT);
    expect(ran.exit).toBe(EXIT.failed);
    expect(await cameIn(scriv)).toEqual(['b.md']);
  });

  it('is shown by --dry-run, with no question and no change', async () => {
    const { scriv, docs } = await listed();
    const id = await placeId(scriv, docs);
    atTerminal(true, '1');
    const ran = await ingest(scriv, docs, '--dry-run');
    expect(ran.stderr).toContain(OUT);
    expect(ran.stderr).toContain(
      `without --dry-run or --no-input, and answer its question, or give --reading ${id}=list or --reading ${id}=style`,
    );
    expect(ran.stderr).not.toContain('Which is it?');
    expect(ran.exit).toBe(EXIT.failed);
    expect(await cameIn(scriv)).toEqual([]);
  });

  it.each([
    ['list', []],
    ['style', ['Own', 'Own']],
  ])('comes in with no question where --reading says %s', async (reading, styles) => {
    const { scriv, docs } = await listed();
    const given = `${await placeId(scriv, docs)}=${reading}`;
    const ran = await ingest(scriv, docs, '--no-input', '--reading', given);
    expect(ran.exit).toBe(EXIT.done);
    expect(await cameIn(scriv)).toEqual(['a.md', 'b.md']);
    expect(await stylesIn(scriv)).toEqual(styles);
  });

  it('takes a reading for each of two places', async () => {
    const { scriv, docs } = await listed({ 'a.md': LISTED['a.md'], 'c.md': '* three\n* four\n' });
    const { stdout } = await ingest(scriv, docs, '--dry-run', '--json');
    const ids = JSON.parse(stdout).questions.map(({ id }: { id: string }) => id);
    expect(ids).toHaveLength(2);
    const given = `${ids[0]}=list, ${ids[1]}=style`;
    const ran = await ingest(scriv, docs, '--reading', given);
    expect(ran.exit).toBe(EXIT.done);
    expect(await stylesIn(scriv)).toEqual(['Own', 'Own']);
  });

  it('takes the readings of the option given twice', async () => {
    const { scriv, docs } = await listed({ 'a.md': LISTED['a.md'], 'c.md': '* three\n* four\n' });
    const { stdout } = await ingest(scriv, docs, '--dry-run', '--json');
    const [a, c] = JSON.parse(stdout).questions.map(({ id }: { id: string }) => id);
    const ran = await ingest(scriv, docs, '--reading', `${a}=style`, `--reading=${c}=style`);
    expect(ran.exit).toBe(EXIT.done);
    expect(await stylesIn(scriv)).toEqual(['Own', 'Own', 'Own', 'Own']);
  });

  it('stops on two readings of one place, and takes the same one twice', async () => {
    const { scriv, docs } = await listed();
    const id = await placeId(scriv, docs);
    const two = await ingest(scriv, docs, '--reading', `${id}=list,${id}=style`);
    expect(two.stderr).toContain(
      `--reading gives the place ${id} two readings, list and style. Give it one.`,
    );
    expect(two.exit).toBe(EXIT.usage);
    expect(await cameIn(scriv)).toEqual([]);
    const same = ['--reading', `${id}=list`, '--reading', `${id}=list`];
    expect((await ingest(scriv, docs, ...same)).exit).toBe(EXIT.done);
  });

  it('stops on a reading of a file that the project compiles already', async () => {
    const { scriv, docs } = await listed();
    const id = await placeId(scriv, docs);
    expect((await ingest(scriv, docs, '--reading', `${id}=list`)).exit).toBe(EXIT.done);
    const again = await ingest(scriv, docs, '--reading', `${id}=style`);
    expect(again.stderr).toContain(
      `The project compiles a.md already, so the items of the file decide how the place ${id} reads. Leave out --reading for it.`,
    );
    expect(again.exit).toBe(EXIT.usage);
    expect(await stylesIn(scriv)).toEqual([]);
  });

  it.each(['a.mdx', 'a.MD'])('is asked of %s too', async (file) => {
    const { scriv, docs } = await listed({ [file]: LISTED['a.md'] });
    const out = await ingest(scriv, docs, '--no-input');
    expect(out.stderr).toContain(OUT.replace('a.md', file));
    expect([out.exit, await cameIn(scriv)]).toEqual([EXIT.failed, []]);
    atTerminal(true, '2');
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect(await cameIn(scriv)).toEqual([file]);
    expect(await stylesIn(scriv)).toEqual(['Own', 'Own']);
  });

  it('is asked of a file that moved and whose items the compile leaves out', async () => {
    const texts = { 'a.md': LISTED['a.md'] };
    const { top, scriv, docs } = await opened(ON_DISK, texts, {
      repository: true,
      fixture: OWN_LIST,
    });
    await ingest(scriv, docs, '--reading', `${await placeId(scriv, docs)}=list`);
    await stage(top, '.');
    await commitFiles(top, {}, 'The project and its files');
    const project = await openProject(scriv);
    const [item] = await under(scriv);
    setItem(
      project,
      flatten(project.binder).find(({ id }) => id === item!.id)!,
      {
        include: false,
      },
    );
    await saveProject(project, {});
    move(docs, 'a.md', 'b.md');
    const out = await ingest(scriv, docs, '--no-input');
    expect(out.stderr).toContain('b.md: it is a.md, which moved.');
    expect(out.stderr).toContain(OUT.replace('a.md', 'b.md'));
    expect(out.exit).toBe(EXIT.failed);
    atTerminal(true, '2');
    expect((await ingest(scriv, docs)).exit).toBe(EXIT.done);
    expect((await under(scriv)).map(({ id }) => id)).toEqual([item!.id]);
    expect(await stylesIn(scriv)).toEqual(['Own', 'Own']);
  });

  it.each(['list', '=list', 'x=other', 'x=list=style', ''])(
    'stops on --reading "%s", which is no ID with a reading',
    async (given) => {
      const { scriv, docs } = await listed();
      const ran = await ingest(scriv, docs, '--reading', given);
      expect(ran.stderr).toContain(`"${given}" is no reading of a place.`);
      expect(ran.exit).toBe(EXIT.usage);
      expect(await cameIn(scriv)).toEqual([]);
    },
  );

  it('stops on a reading that the place does not have, and on an ID of no place', async () => {
    const { scriv, docs } = await listed();
    const id = await placeId(scriv, docs);
    const other = await ingest(scriv, docs, '--reading', `${id}=item`);
    expect(other.stderr).toContain(`The place ${id} reads as list or style, not as item.`);
    write(docs, { 'a.md': '* one\n* 2\n' });
    const old = await ingest(scriv, docs, '--reading', `${id}=list`);
    expect(old.stderr).toContain(
      `No place of the files has the ID ${id}. An ID changes with its file, and with the rules and the format that read it. Run the command with --dry-run and no --reading. It names each place whose two readings conflict, with its ID.`,
    );
    expect([other.exit, old.exit]).toEqual([EXIT.usage, EXIT.usage]);
    expect(await cameIn(scriv)).toEqual([]);
  });
});

describe('item ingest by rules: a heading at another level', () => {
  const FILES = { 'a.md': '### A\n\none\n\n#### B\n\ntwo\n', 'b.md': '## C\n\nthree\n' };
  const SAID =
    'What the compile writes otherwise:\n  a.md: The compile writes 2 headings at another level, the first on line 1.\n';
  const titled = (texts: Record<string, string> = FILES) =>
    opened({ rules: {} }, texts, { fixture: { compile: () => undefined, format: spaced } });

  it('is named in one line for each file, in the words of --dry-run, and is no failure', async () => {
    const { scriv, docs } = await titled();
    const dry = await ingest(scriv, docs, '--dry-run');
    expect(dry.stdout).toContain(SAID);
    expect(dry.stderr).not.toContain('at another level');
    const ran = await ingest(scriv, docs);
    expect(ran.stderr).toContain(SAID);
    expect(ran.exit).toBe(EXIT.done);
    expect(await cameIn(scriv)).toEqual(['a.md', 'a.md', 'b.md']);
  });

  it('is in the JSON, and in no message once the compile writes the file', async () => {
    const { scriv, docs } = await titled();
    const { stdout } = await ingest(scriv, docs, '--json');
    expect(JSON.parse(stdout).writtenOtherwise).toEqual([
      'a.md: The compile writes 2 headings at another level, the first on line 1.',
    ]);
    write(docs, { 'a.md': FILES['a.md'].replaceAll('##', '#').replace('one', 'uno') });
    const dry = await ingest(scriv, docs, '--dry-run');
    expect(`${dry.stdout}${dry.stderr}`).not.toContain('at another level');
    const again = await ingest(scriv, docs);
    expect(again.stderr).not.toContain('at another level');
  });
});
