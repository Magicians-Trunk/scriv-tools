import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { defineCommand } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { GroupedTool, Tool } from '@magicians/command-line/tool';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { streams } from '../../test/cli-streams.ts';
import { orderWith } from '../../test/compile-orders.ts';
import { assigned, withTargetFile } from '../../test/compile-project.ts';
import { stage } from '../../test/disk-repos.ts';
import { made, settle, TWO_ITEMS } from '../../test/typed-projects.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import { readFormatFile, writeFormat } from '../compile/compile-format.ts';
import { openProject } from '../project/open-project.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { defineInputCommand } from './input-command.ts';
import { SCRIVENER_ORDER_READER } from '../compile/order-reader.ts';
import type { OrderReader } from '../compile/order-reader.ts';
import { runProjectUncompile } from './uncompile.ts';
import { itemIngestArgs, itemIngestInput } from './item-ingest-args.ts';
import { runItemIngest } from './text.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({
  command: undefined as Tool | undefined,
  byRules: undefined as Tool | undefined,
}));

/** `item ingest`, by the rules of a Source step. */
const BY_RULES: SourceSettings = { rules: {} };

const ingestCommand = defineInputCommand({
  name: 'scriv-tools item ingest',
  meta: { description: 'Ingests by the rules.' },
  args: itemIngestArgs,
  input: itemIngestInput,
  run: (_context, args) =>
    runItemIngest(args, {
      files: [],
      source: () => Promise.resolve(BY_RULES),
      ordered: async (model) => ({ ...model, order: await orderWith(model, BY_RULES) }),
    }),
});

beforeAll(async () => {
  const { tool } = await import('./main.ts');
  run.command = tool;
  const item = defineCommand({ meta: {}, subCommands: { ingest: ingestCommand } });
  run.byRules = {
    ...tool,
    groups: [{ title: 'Items', commands: { item }, wholeNames: true }],
  } satisfies GroupedTool;
});

/** Runs scriv-tools with `rawArgs`. */
const scrivTools = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** Runs scriv-tools, and checks that it did all that it was told to do. */
async function done(...rawArgs: string[]): Promise<void> {
  const { exit, stderr } = await scrivTools(...rawArgs);
  expect([exit, exit === EXIT.done ? '' : stderr]).toEqual([EXIT.done, '']);
}

/** A front matter folder with one document, which holds the folder's words. */
const front = (id: string, words: string, targetfile?: string) => ({
  id,
  type: 'Folder' as const,
  title: id,
  children: [
    {
      id: `${id}-1`,
      title: words,
      text: words,
      ...(targetfile === undefined ? {} : { custom: { targetfile } }),
    },
  ],
});

/** Gives each format the front matter ALL, and LaTeX the front matter TEX. The last format takes MORE. */
function matter(settings: CompileXml): void {
  for (const [at, choices] of settings.formats.entries()) {
    choices.frontAndBackMatter = {
      defaultFront: { add: true, folderId: at === 0 ? 'ALL' : 'MORE' },
      perFileType: { 'mmd-latex': { front: { add: true, folderId: 'TEX', lock: true } } },
    };
  }
}

/** The format that the project last used, by its types, as its settings keep it. */
const lastOf =
  (format: string, types: string[], current = 'mmd') =>
  (settings: CompileXml): void => {
    settings.currentFileType = current;
    settings.lastUsedFormats = Object.fromEntries(types.map((type) => [type, format]));
  };

/** Commits all that is in a repository. */
async function commit(top: string, message = 'The project and its files'): Promise<void> {
  await stage(top, '.');
  await commitFiles(top, {}, message);
}

/**
 * A project in a repository, with the format Fixture Format for MultiMarkdown and LaTeX, and its copy
 * More, whose front matter differs. With `files`, each document compiles to a file of its own.
 */
async function book({ files = false }: { files?: boolean } = {}) {
  const filed = (at: number, targetfile: string) => ({
    ...TWO_ITEMS[at]!,
    ...(files ? { custom: { targetfile } } : {}),
  });
  const { top, dir } = await made(['mmd', 'mmd-latex'], {
    repository: true,
    items: [filed(0, 'a.md'), filed(1, 'b.md')],
    topLevel: [
      front('ALL', 'General words.', files ? 'front.md' : undefined),
      front('TEX', 'Latex words.', files ? 'front.md' : undefined),
      front('MORE', 'More words.', files ? 'front.md' : undefined),
    ],
    ...(files ? { scrivx: withTargetFile } : {}),
    compile: (settings) => {
      for (const each of assigned(settings)) {
        each.layoutId = AS_IS_LAYOUT;
      }
    },
  });
  await done('format', 'copy', dir, 'Fixture Format', 'More');
  await settle(dir, (settings) => {
    matter(settings);
    lastOf('FMT', ['mmd', 'mmd-latex'])(settings);
  });
  return { top, dir, output: path.join(top, files ? 'docs' : 'book.md') };
}

type Book = Awaited<ReturnType<typeof book>>;

/** Compiles a book with a choice, and commits it with what the compile wrote. */
async function compiled({ top, dir, output }: Book, ...choice: string[]): Promise<void> {
  await done('project', 'compile', dir, '-o', output, ...choice);
  await commit(top);
}

/** The text of a document of a book. */
const textOf = async (dir: string, id: string) =>
  (await scrivTools('item', 'read', dir, `id:${id}`, '--format', 'Fixture Format')).stdout;

const LATEX = ['--file-type', 'mmd-latex'];
const MORE = ['--format', 'More'];

/** What the stop says of the choice whose compile the files are. */
const stopFor = (format: string, type: string, option: string) =>
  new RegExp(
    `At the last commit, .* what the format "${format}" writes for ${type} .*Give ${option}`,
    'su',
  );

describe('project uncompile of files that another choice wrote', () => {
  it.each([
    ['another type wrote it', LATEX, [], stopFor('Fixture Format', 'mmd-latex', '--format')],
    ['the usual type wrote it', [], LATEX, stopFor('Fixture Format', 'mmd', '--format')],
    ['another format wrote it', MORE, [], stopFor('More', 'mmd', '--format')],
    ['the usual format wrote it', [], MORE, stopFor('Fixture Format', 'mmd', '--format')],
  ])('stops where %s, and the project keeps its text', async (_name, wrote, given, says) => {
    const held = await book();
    await compiled(held, ...wrote);
    const stopped = await scrivTools(
      'project',
      'uncompile',
      held.dir,
      '-o',
      held.output,
      '--no-input',
      ...given,
    );
    expect(stopped.stderr).toMatch(says);
    expect(stopped.exit).toBe(EXIT.usage);
    for (const [id, words] of [
      ['ALL-1', 'General words.'],
      ['TEX-1', 'Latex words.'],
      ['MORE-1', 'More words.'],
    ] as const) {
      expect(await textOf(held.dir, id)).toContain(words);
    }
    await done('project', 'uncompile', held.dir, '-o', held.output, ...wrote);
  });

  it('gives the options that the uncompile then goes by', async () => {
    const held = await book();
    await compiled(held, ...LATEX);
    const uncompile = ['project', 'uncompile', held.dir, '-o', held.output];
    const { stderr } = await scrivTools(...uncompile);
    expect(stderr).toContain('--format "Fixture Format" --file-type mmd-latex');
    await done(...uncompile, '--format', 'Fixture Format', ...LATEX);
  });

  it('takes an edit in that was committed before it', async () => {
    const held = await book();
    await compiled(held);
    const text = fs.readFileSync(held.output, 'utf8');
    fs.writeFileSync(held.output, text.replace('one', 'one and more'));
    await commit(held.top, 'An edit of the file');
    await done('project', 'uncompile', held.dir, '-o', held.output);
    expect(await textOf(held.dir, 'A')).toContain('one and more');
  });

  it('goes on where no commit holds the file, or the commit holds a link', async () => {
    const held = await book();
    await commit(held.top);
    await done('project', 'compile', held.dir, '-o', held.output, ...LATEX);
    const uncompile = ['project', 'uncompile', held.dir, '-o', held.output, '--dry-run'];
    expect((await scrivTools(...uncompile)).exit).not.toBe(EXIT.usage);
    const real = path.join(held.top, 'real.md');
    fs.renameSync(held.output, real);
    fs.symlinkSync(real, held.output);
    await commit(held.top);
    expect((await scrivTools(...uncompile)).exit).not.toBe(EXIT.usage);
  });

  it('goes by all the files of a folder', async () => {
    const held = await book({ files: true });
    await compiled(held, ...LATEX);
    const uncompile = ['project', 'uncompile', held.dir, '-o', held.output];
    const stopped = await scrivTools(...uncompile);
    expect([stopped.exit, stopped.stderr]).toEqual([
      EXIT.usage,
      expect.stringMatching(stopFor('Fixture Format', 'mmd-latex', '--format')),
    ]);
    const edited = path.join(held.output, 'a.md');
    fs.writeFileSync(edited, fs.readFileSync(edited, 'utf8').replace('one', 'one more'));
    await commit(held.top, 'An edit, so no choice gives all the files');
    expect((await scrivTools(...uncompile, '--dry-run')).exit).not.toBe(EXIT.usage);
  });

  it('goes on with a choice that gives the same text as another', async () => {
    const held = await book();
    await settle(held.dir, (settings) => {
      for (const choices of settings.formats) {
        delete choices.frontAndBackMatter;
      }
    });
    for (const file of formatFiles(held.dir)) {
      const project = await openProject(held.dir);
      const format = await readFormatFile(file, project.files.promises);
      format.model.separatorSettings.textSeparators.between.type = 'Double';
      fs.writeFileSync(file, writeFormat(format));
    }
    await compiled(held, ...LATEX);
    const uncompile = ['project', 'uncompile', held.dir, '-o', held.output];
    for (const choice of [[], LATEX, MORE]) {
      expect((await scrivTools(...uncompile, ...choice)).exit).toBe(EXIT.done);
    }
  });

  it("ends on a person's stop of the tools of another choice", async () => {
    const held = await book();
    await compiled(held, ...LATEX);
    const person = new AbortController();
    const order: OrderReader = {
      ...SCRIVENER_ORDER_READER,
      again: () => ({
        ...SCRIVENER_ORDER_READER,
        stop: person.signal,
        ordered: async () => {
          person.abort();
          throw new Error('A person stopped the tool.');
        },
      }),
    };
    const line = { project: held.dir, output: held.output, fix: [], side: [] };
    await expect(runProjectUncompile(line, order)).rejects.toThrow('A person stopped the tool.');
  });

  it('passes over a format that does not compile', async () => {
    const held = await book();
    const [, more] = formatFiles(held.dir);
    fs.writeFileSync(more!, '<Broken>');
    await compiled(held);
    fs.writeFileSync(held.output, 'Other words.\n');
    await commit(held.top, 'Other words');
    const { exit, stderr } = await scrivTools(
      'project',
      'uncompile',
      held.dir,
      '-o',
      held.output,
      '--dry-run',
    );
    expect([exit, stderr]).not.toContain(EXIT.usage);
    expect(stderr).not.toContain('Broken');
  });
});

/** The files of the compile formats of a project. */
function formatFiles(dir: string): string[] {
  const folder = path.join(dir, 'Settings', 'Compile Formats');
  return fs
    .readdirSync(folder)
    .toSorted()
    .map((name) => path.join(folder, name));
}

/** Runs that `item ingest` of a folder. */
const ingest = (dir: string, output: string, ...options: string[]) =>
  streams(run.byRules!, ['item', 'ingest', dir, 'id:A', output, ...options]);

describe('item ingest by the rules of files that another choice wrote', () => {
  it('stops, and takes them in by the choice that wrote them', async () => {
    const held = await book({ files: true });
    await compiled(held, ...LATEX);
    const stopped = await ingest(held.dir, held.output);
    expect([stopped.exit, stopped.stderr]).toEqual([
      EXIT.usage,
      expect.stringMatching(stopFor('Fixture Format', 'mmd-latex', '--format')),
    ]);
    expect((await ingest(held.dir, held.output, '--dry-run', ...LATEX)).exit).toBe(EXIT.done);
    expect((await ingest(held.dir, path.join(held.output, 'front.md'), '--dry-run')).exit).toBe(
      EXIT.usage,
    );
    expect((await ingest(held.dir, path.join(held.output, 'a.md'), '--dry-run')).exit).toBe(
      EXIT.done,
    );
  });

  it('goes on where the project of the last commit does not compile', async () => {
    const held = await book({ files: true });
    await done('project', 'compile', held.dir, '-o', held.output);
    const [file] = formatFiles(held.dir);
    const text = fs.readFileSync(file!, 'utf8');
    fs.writeFileSync(file!, text.replaceAll('Type="PageBreak"', 'Type="NoSuchType"'));
    await commit(held.top);
    fs.writeFileSync(file!, text);
    expect(text).toContain('Type="PageBreak"');
    expect((await ingest(held.dir, held.output, '--dry-run')).exit).toBe(EXIT.done);
  });

  it('stops on another last format of the type that it asks for', async () => {
    const held = await book({ files: true });
    await settle(held.dir, lastOf('FMT', ['mmd-latex'], 'pandoc-docx'));
    for (const file of formatFiles(held.dir)) {
      const project = await openProject(held.dir);
      const format = await readFormatFile(file, project.files.promises);
      format.model.supportedTypes = ['mmd-latex', 'mmd-pdf'];
      fs.writeFileSync(file, writeFormat(format));
    }
    await compiled(held, ...LATEX);
    await done('format', 'use', held.dir, 'More', ...LATEX);
    await settle(held.dir, (settings) => void (settings.currentFileType = 'pandoc-docx'));
    const stopped = await ingest(held.dir, held.output, ...LATEX);
    expect([stopped.exit, stopped.stderr]).toEqual([
      EXIT.usage,
      expect.stringContaining(
        'The project now compiles with the format "More", and at the last commit with "Fixture Format"',
      ),
    ]);
  });
});
