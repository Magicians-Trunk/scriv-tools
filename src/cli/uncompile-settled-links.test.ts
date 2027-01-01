/** An uncompile makes a link once, however the file writes the address of its item. */
import * as fs from 'node:fs';
import * as promises from 'node:fs/promises';
import * as path from 'node:path';
import { remove } from 'isomorphic-git';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { commitFiles } from '@magicians/test-utils/disk-repos';
import { EXIT } from '@magicians/command-line/exit-codes';
import { committed, edit, FILED, scrivTools } from '../../test/committed-files.ts';
import { LINKS } from '../../test/compile-project.ts';
import { choicesOf, TRASH } from '../../test/fix-kinds.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { stage } from '../../test/disk-repos.ts';
import { bare, wrapped } from '../../test/round-trip.ts';
import { link } from '../../test/rtf-builder.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

afterEach(() => {
  vi.restoreAllMocks();
});

const NOTHING = { stdout: '', stderr: '', exit: EXIT.done };

/** Two files, the second with two titled items. */
const SHARED = [
  ...FILED,
  { id: 'C', title: 'Gamma', text: 'Gee words', custom: { targetfile: 'b.md' } },
];

/** A compile to many files, whose file a.md takes a link. */
async function linked(items: Parameters<typeof committed>[0], typed: string, compile = LINKS) {
  // The path of a file of two items fits both only where no heading opens the file.
  const format = items === FILED ? bare : wrapped;
  const fixture: Partial<FixtureOptions> = { format, compile, topLevel: [TRASH] };
  const { dir, output } = await committed(items, { filed: true, fixture });
  const [a, b] = ['a.md', 'b.md'].map((name) => path.join(output, name));
  edit(a!, 'First words', `First ${typed} words`);
  const run = (...options: string[]) =>
    scrivTools('project', 'uncompile', dir, '-o', output, ...options);
  return { dir, output, a: a!, b: b!, run };
}

/** The IDs of the fixes of the one choice that a dry run names. */
async function idsOf(run: Awaited<ReturnType<typeof linked>>['run']) {
  const choices = await choicesOf(run);
  expect(choices).toHaveLength(1);
  return choices[0]!.fixes;
}

/** Two files, the second moved into the folder `in`, and the first with a new link to this address. */
async function movedTo(address: string) {
  const { dir, output, a, b, run } = await linked(FILED, '[here](b.md)');
  const repo = path.dirname(dir);
  const to = path.join(output, 'in/b.md');
  await commitFiles(repo, { [path.relative(repo, b)]: fs.readFileSync(b, 'utf8') }, 'Files');
  edit(a, 'b.md', address);
  fs.mkdirSync(path.dirname(to));
  fs.renameSync(b, to);
  await remove({ fs: { promises }, dir: repo, filepath: path.relative(repo, b) });
  await stage(repo, path.relative(repo, to));
  return run;
}

describe('a link that the project has under another address', () => {
  it('is nothing to do, alone and beside a change to another file', async () => {
    const { b, run } = await linked(FILED, '[here](b.md)');
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
    edit(b, 'Bee words', 'Bee sentences');
    const { stdout } = await run('--dry-run');
    expect(stdout).toContain('b.md: a change to the text of "Beta" [B] maps back to its item.');
    expect(stdout).not.toContain('a.md');
  });

  it.each([
    ['more than one item', '[here](b.md)'],
    ['an item in other capitals', '[here](B.md#gamma)'],
    ['more than one item, twice', '[here](b.md) and [here](b.md)'],
  ])('is asked once, where its address fits %s', async (_, typed) => {
    const { run } = await linked(SHARED, typed);
    const fixes = await idsOf(run);
    const last = fixes.findLast(({ words }) => !words.includes('as written'))!;
    expect((await run('--quiet', '--fix', last.id)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('is nothing to do where the other file moved with the same edit', async () => {
    const run = await movedTo('in/b.md');
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('is asked once beside a link that the last commit has', async () => {
    const text = `First words ${link('scrivlnk://C', 'there')}`;
    const { run } = await linked([{ ...SHARED[0]!, text }, ...SHARED.slice(1)], '[there](b.md)');
    const [, gamma] = await idsOf(run);
    expect((await run('--quiet', '--fix', gamma!.id)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('is asked once in other capitals, where the other file moved with the same edit', async () => {
    const run = await movedTo('in/B.md');
    const [beta] = await idsOf(run);
    expect((await run('--quiet', '--fix', beta!.id)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('is asked once in a file that came, in other capitals', async () => {
    const { output, run } = await linked(FILED, 'more');
    fs.writeFileSync(path.join(output, 'c.md'), '# Gamma\n\nGee [there](B.md) words');
    const [beta] = await idsOf(run);
    expect((await run('--quiet', '--fix', beta!.id)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('is nothing to do in a file that came', async () => {
    const { output, run } = await linked(FILED, 'more');
    fs.writeFileSync(path.join(output, 'c.md'), '# Gamma\n\nGee [there](b.md) words');
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('still changes where the file then has another address', async () => {
    const { a, run } = await linked(SHARED, '[here](b.md#gamma)');
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    edit(a, 'b.md#gamma', 'b.md#beta');
    const { stdout } = await run('--dry-run');
    expect(stdout).toContain('a.md: a change to the text of "Alpha" [A] maps back to its item.');
  });

  it('is asked of a link that the last commit has, where the file has another address', async () => {
    const text = `First words ${link('scrivlnk://C', 'there')}`;
    const { a, run } = await linked([{ ...SHARED[0]!, text }, ...SHARED.slice(1)], 'and');
    edit(a, 'b.md#gamma', 'b.md');
    const fixes = await idsOf(run);
    expect(fixes.map(({ words }) => words)).toEqual([
      '"Beta" [B]. The compile then writes b.md#beta.',
      '"Gamma" [C]. The compile then writes b.md#gamma.',
      'None. Keep the link as written.',
    ]);
  });
});

describe('a link in a file, where the compile writes no links', () => {
  it.each([
    ['new words', 'First words', 'First [here](b.md) words'],
    ['words that stood', 'First words', 'First [words](b.md)'],
  ])('is asked once on %s', async (_, was, now) => {
    const { a, run } = await linked(SHARED, '', () => undefined);
    edit(a, 'First  words', was);
    edit(a, was, now);
    const [, gamma] = await idsOf(run);
    expect((await run('--quiet', '--fix', gamma!.id)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it.each([
    ['with no item', '[here](b.md)', 2],
    ['to a site', '[here](https://one.test)', undefined],
    ['to a heading that no item has', '[here](b.md#none)', undefined],
  ])('comes in once %s', async (_, typed, at) => {
    const { run } = await linked(SHARED, typed, () => undefined);
    const fix = at === undefined ? [] : ['--fix', (await idsOf(run))[at]!.id];
    expect((await run('--quiet', ...fix)).exit).toBe(EXIT.done);
    expect(await run('--dry-run')).toEqual(NOTHING);
  });

  it('stays out where it has a title, beside a link that comes in once', async () => {
    const { a, run } = await linked(FILED, '[here](b.md)', () => undefined);
    expect((await run('--quiet')).exit).toBe(EXIT.done);
    edit(a, 'words', 'words and [there](b.md "T") and [](b.md)');
    const { stdout } = await run('--dry-run');
    expect(stdout).toContain('The link "there" has the title "T", which a project can\'t hold.');
    expect(stdout).not.toContain('"here"');
  });
});
