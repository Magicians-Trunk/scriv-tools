import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { initRepo, scratchFolder, stage } from '../../test/disk-repos.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { hashBlob } from 'isomorphic-git';
import { EXIT } from '@magicians/command-line/exit-codes';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { STEP_OUTPUT_VERSION } from '../steps/step-output.ts';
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
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** A new folder that is a git repository of its own, with nothing staged. */
async function repository(): Promise<string> {
  const folder = scratchFolder('scriv-check');
  await initRepo(folder);
  return folder;
}

/** What `compile --check` tells on stderr, and whether its exit code is a difference. */
async function check(...rawArgs: string[]): Promise<{ stderr: string; failed: boolean }> {
  const { stdout, stderr, exit } = await streams(run.command!, [
    'project',
    'compile',
    ...rawArgs,
    '--quiet-placeholders',
    '--check',
  ]);
  expect(stdout).toBe('');
  return { stderr, failed: exit === EXIT.difference };
}

const compile = (...rawArgs: string[]) =>
  streams(run.command!, ['project', 'compile', ...rawArgs, '--quiet-placeholders']);

const project = () =>
  fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: `Hello${PARA}there` }] });

/** What a compile that the command line refuses says on stderr. */
const usage = (...rawArgs: string[]) =>
  told(run.command!, ['project', 'compile', ...rawArgs, '--quiet-placeholders']);

describe('compile --dry-run and --json', () => {
  it('with --dry-run, prints the file it would write, and writes nothing', async () => {
    const output = path.join(scratchFolder('scriv-dry'), 'out.md');
    expect(await compile(project(), '-o', output, '--dry-run')).toEqual({
      stdout: `${output}\n`,
      stderr: 'The command wrote nothing, because --dry-run was given.\n',
      exit: EXIT.done,
    });
    expect(fs.existsSync(output)).toBe(false);
  });

  it("with --json, prints Write's output artifact, with the full path of each file", async () => {
    const output = path.join(scratchFolder('scriv-json'), 'out.md');
    const { stdout } = await compile(project(), '-o', output, '--json');
    expect(JSON.parse(stdout)).toEqual({
      version: STEP_OUTPUT_VERSION,
      dryRun: false,
      written: [path.resolve(output)],
      removed: [],
      warnings: [],
    });
    expect(fs.readFileSync(output, 'utf8')).toContain('Hello');
  });

  it('refuses them on a compile to stdout, which writes no file', async () => {
    for (const option of ['--dry-run', '--json']) {
      expect(await usage(project(), option)).toContain(
        '--dry-run and --json need --output. A compile to stdout writes no file.',
      );
      expect(await usage(project(), '-o', '-', option)).toContain(
        '--dry-run and --json need --output with a path, not -.',
      );
    }
  });

  it('refuses them with --check, which writes nothing already', async () => {
    const output = path.join(scratchFolder('scriv-dry-check'), 'out.md');
    expect(await usage(project(), '-o', output, '--check', '--dry-run')).toContain(
      '--check writes nothing and prints each difference, so it takes no --dry-run or --json.',
    );
  });
});

describe('compile --check, against what git has staged', () => {
  it('fails on a page git has staged differently, even when the disk copy matches', async () => {
    const dir = project();
    const folder = await repository();
    const output = path.join(folder, 'out.md');
    await compile(dir, '-o', output);
    const text = fs.readFileSync(output, 'utf8');
    const line = text.split('\n').indexOf('Hello') + 1;
    fs.writeFileSync(output, text.replace('Hello', 'Hullo '));
    await stage(folder, 'out.md');
    fs.writeFileSync(output, text);
    expect(await check(dir, '-o', output)).toEqual({
      stderr:
        `${output} differs from the compile at line ${line}:\n` +
        '  staged:  "Hullo "\n  compile: "Hello"\n',
      failed: true,
    });
    expect(fs.readFileSync(output, 'utf8')).toBe(text);
    fs.writeFileSync(output, `${text}\nmore`);
    await stage(folder, 'out.md');
    expect((await check(dir, '-o', output)).stderr).toContain(
      '  staged:  "more"\n  compile: no such line\n',
    );
  });

  it('passes on a page git has staged as compiled, even when the disk copy differs', async () => {
    const dir = project();
    const folder = await repository();
    const output = path.join(folder, 'out.md');
    await compile(dir, '-o', output);
    await stage(folder, 'out.md');
    fs.writeFileSync(output, 'changed since');
    expect(await check(dir, '-o', output)).toEqual({ stderr: '', failed: false });
    expect(fs.readFileSync(output, 'utf8')).toBe('changed since');
  });

  it('fails on a page git does not track, there or not, writing nothing', async () => {
    const dir = project();
    const folder = await repository();
    const output = path.join(folder, 'new', 'out.md');
    const untracked = `${output} is different from the compile: git does not track the file.\n`;
    expect(await check(dir, '-o', output)).toEqual({ stderr: untracked, failed: true });
    expect(fs.existsSync(path.join(folder, 'new'))).toBe(false);
    await compile(dir, '-o', output);
    expect(await check(dir, '-o', output)).toEqual({ stderr: untracked, failed: true });
  });

  it('checks each file of a field under the folder, and each image beside it', async () => {
    const image = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-check-')), 'shot.png');
    fs.writeFileSync(image, 'bytes');
    const dir = fixtureOnDisk({
      items: [
        { id: 'A', title: 'A', text: `\\{$SCRImageLink[w:1;h:1]=${image}\\}`, custom: { p: 'a' } },
        { id: 'B', title: 'B', text: 'other', custom: { p: 'guide/b.md' } },
      ],
      scrivx: (scrivx) => {
        scrivx.customFields.push({ id: 'p', type: 'Text', title: 'Page' });
      },
    });
    const folder = await repository();
    await compile(dir, '--field', 'p', '-o', folder);
    // The value a, with no .md, is a folder: A's file and its image go in it.
    await stage(folder, 'a/a.md', 'a/shot.png', 'guide/b.md');
    const taken = `The compile took files from outside the project: ${image}.\n`;
    expect(await check(dir, '--field', 'p', '-o', folder)).toEqual({
      stderr: taken,
      failed: false,
    });
    fs.writeFileSync(path.join(folder, 'a', 'shot.png'), 'other');
    await stage(folder, 'a/shot.png');
    expect(await check(dir, '--field', 'p', '-o', folder)).toEqual({
      stderr: `${taken}${path.join(folder, 'a', 'shot.png')} is not the compile's image.\n`,
      failed: true,
    });
  });

  it('warns of each missing image, and the files that match still pass', async () => {
    const dir = fixtureOnDisk({
      items: [{ id: 'A', title: 'A', text: '\\{$SCRImageLink[]=gone.png\\} <$img:far.png>' }],
    });
    const folder = await repository();
    const output = path.join(folder, 'out.md');
    await compile(dir, '-o', output);
    await stage(folder, 'out.md');
    const rest = ['-o', output, '--check', '--quiet-placeholders'];
    expect(await streams(run.command!, ['project', 'compile', dir, ...rest])).toEqual({
      stdout: '',
      stderr:
        'The compile found no image "gone.png", named in "A". Add the image, or correct its name or path.\n' +
        'The compile found no image "far.png", named in "A". Add the image, or correct its name or path.\n',
      exit: EXIT.done,
    });
  });

  it('stops, writing nothing, when the output is in no git repository', async () => {
    const outside = scratchFolder('scriv-check');
    vi.stubEnv('GIT_CEILING_DIRECTORIES', path.dirname(outside));
    const output = path.join(outside, 'out.md');
    expect(
      await told(run.command!, ['project', 'compile', project(), '-o', output, '--check']),
    ).toContain(
      `--check compares the files with what git has staged, but ${outside} is not in a git repository.\n`,
    );
    expect(fs.readdirSync(outside)).toEqual([]);
  });

  it("stops with the reason when git's index cannot be read", async () => {
    const folder = await repository();
    fs.writeFileSync(path.join(folder, '.git', 'index'), 'not an index');
    const output = path.join(folder, 'out.md');
    expect(await refused(compile(project(), '-o', output, '--check'))).toContain(
      `--check could not read what git has staged for ${output}: `,
    );
    expect(fs.readdirSync(folder)).toEqual(['.git']);
  });

  it('stops with the reason when git has staged a file whose bytes are gone', async () => {
    const folder = await repository();
    const output = path.join(folder, 'out.md');
    fs.writeFileSync(output, 'x');
    await stage(folder, 'out.md');
    const { oid: blob } = await hashBlob({ object: 'x' });
    fs.rmSync(path.join(folder, '.git', 'objects', blob.slice(0, 2), blob.slice(2)));
    expect(await refused(compile(project(), '-o', output, '--check'))).toContain(
      `--check could not read what git has staged for ${output}: Could not find ${blob}.`,
    );
  });
});
