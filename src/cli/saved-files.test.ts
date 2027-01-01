import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams, told } from '../../test/cli-streams.ts';
import { named } from '../../test/compile-project.ts';
import { EXIT } from '@magicians/command-line/exit-codes';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import type { Tool } from '@magicians/command-line/tool';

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
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await Promise.all([import('./whole.ts'), import('./binder.ts'), import('./text.ts')]);
});

/** A project with a contents page and a page, whose TargetFile field names their files. */
const savedProject = () =>
  fixtureOnDisk({ items: [named('INDEX', 'README.md', '<$toc>'), named('A', 'a.md', 'one')] });

describe('a project with a TargetFile custom field', () => {
  it('compiles to the files it names with no --field', async () => {
    const output = scratchFolder('saved-files');
    const compiled = await streams(run.command!, [
      'project',
      'compile',
      savedProject(),
      '-o',
      output,
      '--contents',
      'pages',
      '--quiet-placeholders',
    ]);
    expect(compiled.exit).toBe(EXIT.done);
    expect(fs.readFileSync(path.join(output, 'README.md'), 'utf8')).toContain('* [A](a.md)');
    expect(fs.readFileSync(path.join(output, 'a.md'), 'utf8')).toContain('one');
  });

  it('ends every file with the Document suffix, or with --suffix-files last only the last', async () => {
    const dir = fixtureOnDisk({
      items: [named('A', 'a.md', 'one'), named('B', 'b.md', 'two')],
      format: (format) => void (format.pageLayout = { documentSuffix: '\nThe End' }),
    });
    const compiled = async (...options: string[]) => {
      const output = scratchFolder('suffix-files');
      await streams(run.command!, ['project', 'compile', dir, '-o', output, ...options]);
      const read = (file: string) => fs.readFileSync(path.join(output, file), 'utf8');
      return [read('a.md'), read('b.md')].map((text) => text.endsWith('\nThe End'));
    };
    expect(await compiled()).toEqual([true, true]);
    expect(await compiled('--suffix-files', 'last')).toEqual([false, true]);
    const said = await told(run.command!, ['project', 'compile', dir, '--suffix-files', 'first']);
    expect(said).toBe(
      '--suffix-files takes every or last, not first.\n\n' +
        "  --suffix-files  Which files of a compile to many files end with the compile format's Document suffix. every, the default, ends each file with it. last ends only the last file in compile order.\n\n" +
        'Run scriv-tools project compile --help to see its arguments and options.\n',
    );
  });

  it('makes the folder that an output with a slash names, for a file with the name of the project', async () => {
    const dir = savedProject();
    const output = path.join(scratchFolder('new-folder'), 'out/');
    const command = ['project', 'compile', dir, '--one-file', '--quiet-placeholders', '-o', output];
    expect((await streams(run.command!, command)).exit).toBe(EXIT.done);
    const name = path.basename(dir, '.scriv');
    expect(fs.readdirSync(output)).toEqual([`${name}.md`]);
    const exported = await streams(run.command!, [
      'item',
      'export',
      dir,
      'id:A',
      '-o',
      `${output}new/`,
    ]);
    expect(exported.exit).toBe(EXIT.done);
    expect(fs.readdirSync(`${output}new`)).toEqual([`${name}.json`, `${name}.md`]);
  });

  it('reads the output of an uncompile as the compile writes it', async () => {
    const { compiledOutput } = await import('./uncompile.ts');
    const many = savedProject();
    const one = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    expect(await compiledOutput(many, '/work/out/')).toBe('/work/out');
    expect(await compiledOutput(one, '/work/out')).toBe('/work/out');
    expect(await compiledOutput(one, '/work/out/')).toBe(
      `/work/out/${path.basename(one, '.scriv')}.md`,
    );
  });

  it('says that its files need --output', async () => {
    const said = await told(run.command!, ['project', 'compile', savedProject()]);
    expect(said).toContain(
      '--field and --check need --output. The TargetFile custom field of the project names the files that it compiles to.',
    );
  });

  it('compiles to one file with --one-file', async () => {
    const output = path.join(scratchFolder('one-file'), 'Notes.md');
    const { exit } = await streams(run.command!, [
      'project',
      'compile',
      savedProject(),
      '--one-file',
      '-o',
      output,
      '--quiet-placeholders',
    ]);
    expect(exit).toBe(EXIT.done);
    expect(fs.readFileSync(output, 'utf8')).toContain('one');
    expect(fs.existsSync(path.join(path.dirname(output), 'a.md'))).toBe(false);
  });

  it('writes its one file to stdout with --one-file and no --output', async () => {
    const { stdout, exit } = await streams(run.command!, [
      'project',
      'compile',
      savedProject(),
      '--one-file',
      '--quiet-placeholders',
    ]);
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain('one');
  });

  it('refuses --one-file with --field', async () => {
    const said = await told(run.command!, [
      'project',
      'compile',
      savedProject(),
      '--one-file',
      '--field',
      'targetfile',
      '-o',
      'out.md',
    ]);
    expect(said).toContain(
      '--one-file compiles to one file, and --field to a file for each value of a custom field. Give one of them.',
    );
  });

  it('refuses --suffix-files on a compile to one file', async () => {
    const refusal =
      '--suffix-files chooses which files of a compile to many files end with the Document suffix, and this compile writes one file. Give --field, or leave out --suffix-files.';
    const options = ['--suffix-files', 'last', '-o', 'out.md'];
    const oneFile = ['project', 'compile', savedProject(), '--one-file', ...options];
    expect(await told(run.command!, oneFile)).toContain(refusal);
    const noField = [
      'project',
      'compile',
      fixtureOnDisk({ items: [named('A', undefined, 'one')] }),
    ];
    expect(await told(run.command!, [...noField, ...options])).toContain(refusal);
  });

  it('nests and unlinks the list of pages as the options say', async () => {
    const dir = fixtureOnDisk({
      items: [
        named('INDEX', 'README.md', '<$toc>'),
        { ...named('A', 'a.md', 'one'), children: [named('B', 'b.md', 'two')] },
      ],
    });
    const read = async (...options: string[]) =>
      (
        await streams(run.command!, [
          'item',
          'read',
          dir,
          'id:INDEX',
          '--contents',
          'pages',
          ...options,
        ])
      ).stdout;
    expect(await read()).toBe('* [A](a.md)\n    * [B](b.md)');
    expect(await read('--pages-depth', '1')).toBe('* [A](a.md)');
    expect(await read('--pages-nesting', 'binder')).toBe('* [A](a.md)\n    * [B](b.md)');
    expect(await read('--pages-nesting', 'headings', '--contents-links', 'no')).toBe('* A\n* B');
  });

  it("shows the list of pages in an item export's compiled text, as the options say", async () => {
    const dir = savedProject();
    const output = path.join(scratchFolder('export-pages'), 'index');
    const exported = async (...options: string[]) => {
      await streams(run.command!, ['item', 'export', dir, 'id:INDEX', '-o', output, ...options]);
      return fs.readFileSync(`${output}.md`, 'utf8');
    };
    expect(await exported('--contents', 'pages', '--contents-links', 'no')).toContain('\n* A\n');
    expect(await exported()).not.toContain('* A');
  });

  it('stops on a list of pages that is not in the options', async () => {
    const dir = savedProject();
    const read = (...options: string[]) =>
      told(run.command!, ['item', 'read', dir, 'id:INDEX', ...options], EXIT.usage);
    expect(await read('--contents', 'figures')).toContain(
      '--contents takes one of these values: headings, pages.',
    );
    expect(await read('--pages-depth', '0')).toContain(
      '--pages-depth takes a whole number, from 1.',
    );
    expect(await read('--pages-nesting', 'headings', '--pages-depth', '2')).toContain(
      '--pages-depth limits a list of pages that nests by the binder.',
    );
  });

  it('reads an item with <$toc> as the list of pages of its file', async () => {
    const { stdout } = await streams(run.command!, [
      'item',
      'read',
      savedProject(),
      'id:INDEX',
      '--contents',
      'pages',
      '--quiet-placeholders',
    ]);
    expect(stdout).toBe('* [A](a.md)');
  });

  it('names once the item with <$toc> that no file holds', async () => {
    const dir = fixtureOnDisk({
      items: [named('LOOSE', undefined, '<$toc>'), named('A', 'a.md', 'one')],
    });
    const said = await told(
      run.command!,
      ['item', 'read', dir, 'id:LOOSE', '--contents', 'pages', '--quiet-placeholders'],
      EXIT.failed,
    );
    expect(said).toContain(
      'Unsupported: a table of contents of pages outside every file in "LOOSE" (LOOSE). Give the item a value in the custom field targetfile\n',
    );
  });

  it("reports only the item's own placeholders, not those of the pages it lists", async () => {
    const dir = fixtureOnDisk({
      items: [named('INDEX', 'README.md', '<$toc>'), named('A', 'a.md', '<$nope>')],
    });
    const { stdout, stderr } = await streams(run.command!, [
      'item',
      'read',
      dir,
      'id:INDEX',
      '--contents',
      'pages',
    ]);
    expect(stdout).toBe('* [A](a.md)');
    expect(stderr).toBe('');
  });

  it('reads an item of a project with no TargetFile field as its own text', async () => {
    const dir = fixtureOnDisk({
      items: [named('A', 'a.md', 'one')],
      scrivx: (scrivx) => {
        scrivx.customFields = scrivx.customFields.filter(({ id }) => id !== 'targetfile');
      },
    });
    const { stdout } = await streams(run.command!, [
      'item',
      'read',
      dir,
      'id:A',
      '--quiet-placeholders',
    ]);
    expect(stdout).toBe('one');
  });
});

/** Compiles a project whose item goes to the file `target`, to a folder beside a page of a person's own. */
async function compiledTo(target: string, before: (output: string) => void = () => {}) {
  const folder = scratchFolder('leaves');
  const output = path.join(folder, 'out');
  fs.mkdirSync(output);
  fs.writeFileSync(path.join(folder, 'victim.md'), 'mine');
  before(output);
  const dir = fixtureOnDisk({
    items: [named('GOOD', 'good.md', 'one'), named('BAD', target, 'two')],
  });
  const said = await told(run.command!, ['project', 'compile', dir, '-o', output], EXIT.failed);
  return { folder, output, said };
}

describe('a project whose files lead out of the output folder', () => {
  it.each(['../victim.md', 'sub/../../victim.md', '..\\victim.md'])(
    'writes nothing where the field names %s',
    async (target) => {
      const { folder, output, said } = await compiledTo(target);
      expect(said).toContain(
        `scriv-tools writes nothing while a file is outside the output folder: "${target}" (BAD). Give each item a path in the folder.`,
      );
      expect(fs.readFileSync(path.join(folder, 'victim.md'), 'utf8')).toBe('mine');
      expect(fs.readdirSync(output)).toEqual([]);
    },
  );

  it('writes nothing where a folder in the output is a link that leads out of it', async () => {
    const { folder, output, said } = await compiledTo('sub/victim.md', (at) =>
      fs.symlinkSync(path.dirname(at), path.join(at, 'sub')),
    );
    expect(said).toContain(
      `scriv-tools writes nothing, because ${path.join(output, 'sub')} is a link that leads out of the output folder, to ${folder}. Remove the link, then compile again.`,
    );
    expect(fs.readFileSync(path.join(folder, 'victim.md'), 'utf8')).toBe('mine');
    expect(fs.readdirSync(output)).toEqual(['sub']);
  });

  it('writes nothing where an image of a compile to one file goes through a link out of its folder', async () => {
    const folder = scratchFolder('one-file-link');
    const [output, victim] = ['out', 'victim'].map((name) => path.join(folder, name));
    fs.mkdirSync(output!);
    fs.mkdirSync(victim!);
    fs.writeFileSync(path.join(victim!, 'x.png'), 'mine');
    fs.symlinkSync('../victim', path.join(output!, 'sub'));
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: '<$img:sub/x;w=1;h=1>' }],
      topLevel: [
        { id: 'P', title: 'sub/x', type: 'Image', file: { extension: 'png', content: 'theirs' } },
      ],
    });
    const command = ['project', 'compile', dir, '-o', path.join(output!, 'out.md')];
    expect(await told(run.command!, command, EXIT.failed)).toContain(
      `scriv-tools writes nothing, because ${path.join(output!, 'sub')} is a link that leads out of the output folder, to ${victim}. Remove the link, then compile again.`,
    );
    expect(fs.readFileSync(path.join(victim!, 'x.png'), 'utf8')).toBe('mine');
    expect(fs.readdirSync(output!)).toEqual(['sub']);
  });
});
