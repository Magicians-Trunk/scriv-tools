import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams, told } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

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
  await Promise.all([import('./whole.ts'), import('./kept.ts'), import('./formats.ts')]);
  await Promise.all([import('./templates.ts'), import('./text.ts'), import('./lists.ts')]);
});

/** A project of two items, whose file names the Mac that saved it, and a folder for what a command writes. */
function held() {
  const dir = fixtureOnDisk({
    items: [
      { id: 'A', title: 'A', text: 'one' },
      { id: 'B', title: 'B', text: 'two', notes: 'a note' },
    ],
  });
  const file = path.join(dir, `${path.basename(dir, '.scriv')}.scrivx`);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/Device="[^"]*"/, 'Device="Ada"'));
  return { dir, file, out: path.join(scratchFolder('command-forms'), 'new') };
}

/** Each path under a folder, with what each file holds. */
const everyFile = (folder: string) =>
  fs
    .readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .map((name) => path.join(folder, name))
    .filter((file) => fs.statSync(file).isFile())
    .map((file) => [file, fs.readFileSync(file, 'latin1')]);

const TEMPLATE = ['--title', 'T', '--category', 'Fiction', '--icon', 'TemplateBlank'];

type Held = ReturnType<typeof held>;

describe('a command that writes', () => {
  it.each<[string, (at: Held) => string[], (at: Held) => string[]]>([
    [
      'format export',
      ({ dir, out }) => ['format', 'export', dir, '-o', `${out}/f.scrformat`],
      ({ out }) => [`${out}/f.scrformat`],
    ],
    [
      'template save',
      ({ dir, out }) => ['template', 'save', dir, '-o', `${out}/t.scrivtemplate`, ...TEMPLATE],
      ({ out }) => [`${out}/t.scrivtemplate`],
    ],
    [
      'item export',
      ({ dir, out }) => ['item', 'export', dir, 'id:A', '-o', `${out}/a`],
      ({ out }) => [`${out}/a.md`, `${out}/a.json`],
    ],
    ['project mac-device', ({ dir }) => ['project', 'mac-device', dir], ({ file }) => [file]],
  ])('%s takes --dry-run, --json and --quiet', async (_, line, files) => {
    const at = held();
    const before = everyFile(at.dir);
    const dry = await streams(run.command!, [...line(at), '--dry-run', '--json']);
    expect(dry.exit).toBe(EXIT.done);
    expect(JSON.parse(dry.stdout)).toMatchObject({ dryRun: true, written: files(at) });
    expect(everyFile(at.dir)).toEqual(before);
    expect(fs.existsSync(at.out)).toBe(false);
    const real = await streams(run.command!, line(at));
    expect(real.stdout).toBe(`${files(at).join('\n')}\n`);
    expect(files(at).every((file) => fs.existsSync(file))).toBe(true);
    const replace = line(at)[1] === 'mac-device' ? [] : ['--replace'];
    const quiet = await streams(run.command!, [...line(at), ...replace, '--quiet']);
    expect(quiet).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
  });

  it('snapshot take prints the date of the snapshot, which snapshot read takes', async () => {
    const { dir } = held();
    const take = ['snapshot', 'take', dir, 'id:A', 'Before'];
    const before = everyFile(dir);
    const dry = await streams(run.command!, [...take, '--dry-run']);
    expect(dry.stdout).toMatch(/^\d{4}-\d\d-\d\d /);
    expect(everyFile(dir)).toEqual(before);
    const date = (await streams(run.command!, take)).stdout.trim();
    const read = await streams(run.command!, ['snapshot', 'read', dir, 'id:A', date]);
    expect(read.stdout).toContain('one');
  });

  it('project mac-device says what it wrote before a project that stops it', async () => {
    const { dir, file } = held();
    const { stdout, exit } = await streams(run.command!, [
      'project',
      'mac-device',
      dir,
      '/gone/Gone.scriv',
    ]);
    expect(stdout).toBe(`${file}\n`);
    expect(exit).not.toBe(EXIT.done);
  });
});

describe('an old habit', () => {
  it.each([
    [['item', 'list', 'P'], 'To print the items, use scriv-tools binder show PROJECT.'],
    [['help'], 'scriv-tools has no command help. For the help, use scriv-tools --help.'],
    [['item', 'help'], 'For the help, use scriv-tools item --help.'],
    [
      ['format', 'use', 'P', '--format', 'X'],
      'scriv-tools format use has no option --format. Give the format after the project, with no option: scriv-tools format use PROJECT FORMAT.',
    ],
    [
      ['format', 'set', 'P', '--format', 'X', '--pandoc', 'yes'],
      'with no option: scriv-tools format set PROJECT FORMAT.',
    ],
    [
      ['format', 'copy', 'P', 'Y', '--format', 'X'],
      'with no option: scriv-tools format copy PROJECT FORMAT NAME.',
    ],
    [
      ['format', 'export', 'P', '--format=X', '-o', 'x.scrformat'],
      'scriv-tools format export PROJECT FORMAT -o FILE.',
    ],
    [
      ['project', 'compile', 'P', 'out.md'],
      'it does not take out.md. To write to it, give -o out.md.',
    ],
    [['project', 'compile', 'P', 'a.md', 'b.md'], 'Leave out those words.'],
    [
      ['project', 'compile', 'P', '-o', 'x.docx'],
      'The compile writes Markdown, not a .docx file. Give --output a name that ends in .md',
    ],
    [['item', 'read', 'P', '12'], 'Not a selector: "12". To name an item by its ID, give id:12.'],
  ])('%j says what to use', async (line, said) => {
    expect(await told(run.command!, line, EXIT.usage)).toContain(said);
  });
});

describe('a command about one item or one format', () => {
  it('item read takes a selector', async () => {
    const { dir } = held();
    const read = async (...words: string[]) =>
      (await streams(run.command!, ['item', 'read', dir, ...words])).stdout;
    expect(await read('id:B')).toBe('two');
    expect(await read('path:Draft/B')).toBe('two');
    expect(await read('path:Draft/B', '--notes')).toBe('a note\n');
    expect(await told(run.command!, ['item', 'read', dir, 'id:GONE'], EXIT.notFound)).toContain(
      'id:GONE',
    );
  });

  it('snapshot list prints a line for each snapshot, or JSON with --json, as the other lists do', async () => {
    const { dir } = held();
    const taken = async (title: string) =>
      (await streams(run.command!, ['snapshot', 'take', dir, 'id:A', title])).stdout.trim();
    const [before, untitled] = [await taken('Before'), await taken('')];
    const list = ['snapshot', 'list', dir, 'id:A'];
    expect((await streams(run.command!, list)).stdout).toBe(`${before}\tBefore\n${untitled}\t\n`);
    const json = JSON.parse((await streams(run.command!, [...list, '--json'])).stdout);
    expect(json).toMatchObject([{ date: before, title: 'Before' }, { date: untitled }]);
  });

  it('format show and format delete take the format as an argument', async () => {
    const { dir } = held();
    await streams(run.command!, ['format', 'new', dir, 'Site']);
    const show = await streams(run.command!, ['format', 'show', dir, 'Fixture Format']);
    expect(JSON.parse(show.stdout).file).toContain('Fixture-Format');
    await streams(run.command!, ['format', 'delete', dir, 'Site', '--yes']);
    const { stdout } = await streams(run.command!, ['format', 'list', dir]);
    expect(stdout).toContain('Fixture Format');
    expect(stdout).not.toContain('Site');
  });
});

describe('a command whose result is always JSON', () => {
  it.each([
    ['binder', 'show'],
    ['project', 'lists'],
    ['project', 'files'],
    ['format', 'show'],
  ])('%s %s takes --json, and prints the same', async (group, name, ...words) => {
    const line = [group, name, held().dir, ...words];
    const { stdout, exit } = await streams(run.command!, line);
    expect(exit).toBe(EXIT.done);
    expect(await streams(run.command!, [...line, '--json'])).toMatchObject({ stdout, exit });
  });
});
