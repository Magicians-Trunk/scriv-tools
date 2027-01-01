import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { defineCommand } from '@magicians/command-line/commands';
import type { GroupedTool, Tool } from '@magicians/command-line/tool';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { streams } from '../../test/cli-streams.ts';
import { assigned, withTargetFile } from '../../test/compile-project.ts';
import { stage } from '../../test/disk-repos.ts';
import { kept, made, settle, TWO_ITEMS } from '../../test/typed-projects.ts';
import { orderWith } from '../../test/compile-orders.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { readFormatFile, writeFormat } from '../compile/compile-format.ts';
import { openProject } from '../project/open-project.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { defineInputCommand } from './input-command.ts';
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

afterEach(() => void vi.restoreAllMocks());

/** Runs scriv-tools with `rawArgs`. */
const scrivTools = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** The two, each compiled by its TargetFile to a file of its own. */
const FILED = [
  { ...TWO_ITEMS[0]!, custom: { targetfile: 'a.md' } },
  { ...TWO_ITEMS[1]!, custom: { targetfile: 'b.md' } },
];

/** The line of a page break for LaTeX. */
const NEW_PAGE = '`\\newpage`{=latex}';

describe('--file-type', () => {
  it('names the type that project compile, item read and item export write for', async () => {
    const { dir, top } = await made(['mmd', 'mmd-latex']);
    const asked = ['--format', 'Fixture Format', '--file-type', 'mmd-latex'];
    const compiled = await scrivTools('project', 'compile', dir, ...asked);
    expect([compiled.exit, compiled.stderr]).toEqual([
      EXIT.done,
      'The compile writes Markdown for MultiMarkdown > LaTeX (.tex). Another tool, such as MultiMarkdown, makes the final file from it.\n',
    ]);
    expect(compiled.stdout).toContain(NEW_PAGE);
    const read = await scrivTools('item', 'read', dir, 'id:A', ...asked);
    expect(read.stderr).toContain('The compile writes Markdown for MultiMarkdown > LaTeX (.tex).');
    const output = path.join(top, 'item');
    const exported = await scrivTools('item', 'export', dir, 'id:A', '-o', output, ...asked);
    expect(exported.stderr).toContain('The compile writes Markdown for');
    expect((await scrivTools('project', 'compile', dir)).stdout).not.toContain(NEW_PAGE);
  });

  it('stops on a name that it does not know, and names the nearest', async () => {
    const { dir } = await made(['mmd']);
    const ran = await scrivTools('project', 'compile', dir, '--file-type', 'mmd-latx');
    expect(ran.exit).toBe(EXIT.usage);
    expect(ran.stderr).toContain('The nearest value is mmd-latex.');
  });

  it('stops where the project has no last format of the type, and where the format lacks it', async () => {
    const { dir } = await made(['mmd']);
    const none = await scrivTools('project', 'compile', dir, '--file-type', 'pandoc-docx');
    expect([none.exit, none.stderr.includes('Give the format with --format.')]).toEqual([
      EXIT.notFound,
      true,
    ]);
    const asked = ['--format', 'Fixture Format', '--file-type', 'pandoc-docx'];
    const lacks = await scrivTools('project', 'compile', dir, ...asked);
    expect(lacks.exit).toBe(EXIT.usage);
    expect(lacks.stderr).toContain('It compiles to: mmd (MultiMarkdown (.md)).');
  });

  it('changes nothing that the project keeps', async () => {
    const { dir } = await made(['mmd', 'mmd-latex']);
    const before = await kept(dir);
    await scrivTools(
      'project',
      'compile',
      dir,
      '--format',
      'Fixture Format',
      '--file-type',
      'mmd-latex',
    );
    expect(await kept(dir)).toEqual(before);
  });
});

describe('format use', () => {
  it('writes only the last format for MultiMarkdown where the format has it', async () => {
    const { dir } = await made(['mmd', 'mmd-latex'], {
      compile: (settings) => {
        settings.currentFileType = 'pdf';
        settings.lastUsedFormats = {};
      },
    });
    expect((await scrivTools('format', 'use', dir, 'Fixture Format')).exit).toBe(0);
    expect(await kept(dir)).toEqual({ currentFileType: 'pdf', lastUsedFormats: { mmd: 'FMT' } });
  });

  it('records a format with no MultiMarkdown under its type, which becomes the current one', async () => {
    const { dir } = await made(['mmd-latex', 'mmd-pdf'], {
      compile: (settings) => void (settings.lastUsedFormats = {}),
    });
    const use = ['format', 'use', dir, 'Fixture Format'];
    const unsure = await scrivTools(...use);
    expect([unsure.exit, unsure.stderr.includes('Give one of them with --file-type.')]).toEqual([
      EXIT.usage,
      true,
    ]);
    const used = await scrivTools(...use, '--file-type', 'mmd-pdf');
    expect([used.exit, used.stderr]).toEqual([EXIT.done, '']);
    expect(await kept(dir)).toEqual({
      currentFileType: 'mmd-pdf',
      lastUsedFormats: { 'mmd-pdf': 'FMT' },
    });
    expect((await scrivTools('project', 'compile', dir)).stdout).toContain(NEW_PAGE);
  });

  it('says how to compile with the format where the project has a last one for MultiMarkdown', async () => {
    const { dir } = await made(['pandoc-docx'], {
      compile: (settings) => void (settings.lastUsedFormats = { mmd: 'OTHER' }),
    });
    const used = await scrivTools('format', 'use', dir, 'Fixture Format');
    expect(used.stderr).toContain(
      'The project also keeps a last format for MultiMarkdown (.md), which a command takes where you give no --format. To compile with "Fixture Format", give --file-type pandoc-docx.',
    );
    expect((await kept(dir)).lastUsedFormats).toEqual({ mmd: 'OTHER', 'pandoc-docx': 'FMT' });
  });
});

describe('the formats that a project last used, by file type', () => {
  it('take a copy under the type that it compiles to, or none where nothing chooses it', async () => {
    const { dir } = await made(['mmd-latex', 'mmd-pdf'], {
      compile: (settings) => {
        settings.currentFileType = 'mmd-pdf';
        settings.lastUsedFormats = {};
      },
    });
    await scrivTools('format', 'copy', dir, 'Fixture Format', 'Copy');
    const { lastUsedFormats, currentFileType } = await kept(dir);
    expect([Object.keys(lastUsedFormats), currentFileType]).toEqual([['mmd-pdf'], 'mmd-pdf']);
    await settle(dir, (settings) => void (settings.currentFileType = 'rtf'));
    const copied = await scrivTools('format', 'copy', dir, 'Fixture Format', 'Third');
    expect(copied.stderr).toContain(
      'The copy "Third" is not the format that the project compiles with, since nothing says which of its file types to compile for: mmd-latex (MultiMarkdown > LaTeX (.tex)), mmd-pdf (MultiMarkdown > PDF).',
    );
    expect((await kept(dir)).lastUsedFormats).toEqual(lastUsedFormats);
  });

  it('take a format that a section type gets a layout of, under its type or none', async () => {
    const { dir } = await made(['mmd-latex', 'mmd-pdf'], {
      compile: (settings) => {
        settings.currentFileType = 'rtf';
        settings.lastUsedFormats = {};
      },
    });
    const assign = async () =>
      (
        await scrivTools(
          'format',
          'assign',
          dir,
          'Section',
          'Heading',
          '--format',
          'Fixture Format',
        )
      ).exit;
    expect([await assign(), (await kept(dir)).lastUsedFormats]).toEqual([EXIT.done, {}]);
    await settle(dir, (settings) => void (settings.currentFileType = 'mmd-latex'));
    expect([await assign(), (await kept(dir)).lastUsedFormats]).toEqual([
      EXIT.done,
      { 'mmd-latex': 'FMT' },
    ]);
  });

  it('go to the next format of the type where one is deleted, or away', async () => {
    const { dir } = await made(['mmd', 'mmd-latex']);
    await scrivTools('format', 'copy', dir, 'Fixture Format', 'Copy');
    const project = await openProject(dir);
    const file = path.join(dir, 'Settings', 'Compile Formats', 'Copy.scrformat');
    const copy = await readFormatFile(file, project.files.promises);
    copy.model.supportedTypes = ['mmd'];
    fs.writeFileSync(file, writeFormat(copy));
    await settle(dir, (settings) => {
      settings.lastUsedFormats = { mmd: 'FMT', 'mmd-latex': 'FMT', pdf: 'FMT' };
    });
    await scrivTools('format', 'delete', dir, 'Fixture Format', '--yes');
    expect((await kept(dir)).lastUsedFormats).toEqual({ mmd: copy.id, pdf: 'FMT' });
  });
});

/** A repository with the project at its last commit, and its compile for a type beside it. */
async function committed() {
  const { top, dir } = await made(['mmd-latex', 'mmd-pdf', 'mmd-html'], {
    repository: true,
    items: FILED,
    scrivx: withTargetFile,
    compile: (settings) => {
      settings.currentFileType = 'mmd-html';
      settings.lastUsedFormats = { 'mmd-html': 'FMT', 'mmd-latex': 'FMT' };
      for (const each of assigned(settings)) {
        each.layoutId = AS_IS_LAYOUT;
      }
    },
  });
  const output = path.join(top, 'docs');
  await scrivTools('project', 'compile', dir, '-o', output);
  await stage(top, '.');
  await commitFiles(top, {}, 'The project and its files');
  return { top, dir, output };
}

/** What a stop on another type since the last commit says. */
const OTHER_TYPE =
  'The project now compiles for mmd-latex (MultiMarkdown > LaTeX (.tex)), and at the last commit for mmd-html (MultiMarkdown > Web Page (.html)), so nothing says which one the files are for. Give the type of the files with --file-type.';

/** What a stop on another format since the last commit says. */
const OTHER_FORMAT =
  'The project now compiles with the format "Copy", and at the last commit with "Fixture Format", so nothing says which one wrote the files. Give the format that wrote them with --format.';

const toLatex = (settings: CompileXml) => void (settings.currentFileType = 'mmd-latex');

describe('project uncompile, where the choice of the compile changed since the last commit', () => {
  it('stops on another file type, until --file-type says which', async () => {
    const { dir, output } = await committed();
    await settle(dir, toLatex);
    const uncompile = ['project', 'uncompile', dir, '-o', output, '--dry-run'];
    const stopped = await scrivTools(...uncompile, '--format', 'Fixture Format');
    expect([stopped.exit, stopped.stderr.includes(OTHER_TYPE)]).toEqual([EXIT.usage, true]);
    expect((await scrivTools(...uncompile, '--file-type', 'mmd-html')).exit).toBe(EXIT.done);
  });

  it('stops on another format, until --format says which', async () => {
    const { dir, output } = await committed();
    await scrivTools('format', 'copy', dir, 'Fixture Format', 'Copy');
    const uncompile = ['project', 'uncompile', dir, '-o', output, '--dry-run'];
    const stopped = await scrivTools(...uncompile);
    expect([stopped.exit, stopped.stderr.includes(OTHER_FORMAT)]).toEqual([EXIT.usage, true]);
    expect((await scrivTools(...uncompile, '--format', 'Fixture Format')).exit).toBe(EXIT.done);
  });
});

/** Runs that `item ingest` of a folder, which writes nothing. */
const ingest = (dir: string, output: string, ...options: string[]) =>
  streams(run.byRules!, ['item', 'ingest', dir, 'id:A', output, '--dry-run', ...options]);

describe('item ingest by the rules, where the choice of the compile changed since the last commit', () => {
  it('stops on another file type, until --file-type says which', async () => {
    const { dir, output } = await committed();
    expect((await ingest(dir, output)).exit).toBe(EXIT.done);
    await settle(dir, toLatex);
    const stopped = await ingest(dir, output, '--format', 'Fixture Format');
    expect([stopped.exit, stopped.stderr.includes(OTHER_TYPE)]).toEqual([EXIT.usage, true]);
    expect((await ingest(dir, output, '--file-type', 'mmd-html')).exit).toBe(EXIT.done);
  });

  it('stops on another format, until --format says which', async () => {
    const { dir, output } = await committed();
    await scrivTools('format', 'copy', dir, 'Fixture Format', 'Copy');
    const stopped = await ingest(dir, output);
    expect([stopped.exit, stopped.stderr.includes(OTHER_FORMAT)]).toEqual([EXIT.usage, true]);
    expect((await ingest(dir, output, '--format', 'Fixture Format')).exit).toBe(EXIT.done);
  });

  it('goes on where the last commit chose no format, or git holds no commit', async () => {
    const { dir, output } = await committed();
    await settle(dir, (settings) => void (settings.lastUsedFormats = {}));
    await stage(path.dirname(dir), '.');
    await commitFiles(path.dirname(dir), {}, 'No last format');
    await settle(dir, (settings) => void (settings.lastUsedFormats = { 'mmd-html': 'FMT' }));
    expect((await ingest(dir, output)).exit).toBe(EXIT.done);
    const { top, dir: alone } = await made(['mmd'], { scrivx: withTargetFile });
    fs.mkdirSync(path.join(top, 'docs'));
    fs.writeFileSync(path.join(top, 'docs', 'c.md'), 'Three.\n');
    expect((await ingest(alone, path.join(top, 'docs'))).exit).toBe(EXIT.done);
  });

  it('stops on a failed read of the commit', async () => {
    const { dir, output } = await committed();
    fs.writeFileSync(path.join(path.dirname(dir), '.git', 'HEAD'), 'ref: refs/heads/a\n');
    fs.writeFileSync(
      path.join(path.dirname(dir), '.git', 'refs', 'heads', 'a'),
      'ref: refs/heads/a\n',
    );
    expect((await ingest(dir, output)).exit).not.toBe(EXIT.done);
  });

  it('stops on a failed read of the files of the commit', async () => {
    const { dir, output } = await committed();
    const git = path.join(path.dirname(dir), '.git');
    fs.rmSync(path.join(git, 'objects'), { recursive: true });
    const ran = await ingest(dir, output);
    expect(ran.exit).not.toBe(EXIT.done);
    expect(ran.stderr).toContain('Could not find');
  });
});
