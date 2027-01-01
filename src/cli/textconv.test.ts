import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { PARA } from '../../test/rtf-builder.ts';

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

const textconv = (file: string) => streams(run.command!, ['version', 'textconv', file]);

/** A project with one page, whose files the command reads one at a time. */
const project = () =>
  fixtureOnDisk({
    items: [{ id: 'A', title: 'Chapter 1', text: `one${PARA}two`, synopsis: 'In short' }],
  });

it("prints a page's text and a synopsis, and says nothing else", async () => {
  const page = path.join(project(), 'Files', 'Data', 'A');
  expect(await textconv(path.join(page, 'content.rtf'))).toEqual({
    stdout: 'one\ntwo\n',
    stderr: '',
    exit: EXIT.done,
  });
  expect((await textconv(path.join(page, 'synopsis.txt'))).stdout).toBe('In short');
});

it('takes a path that starts with a dash after --, as the git config gives it', async () => {
  const dir = project();
  const file = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
  const { stdout } = await streams(run.command!, ['version', 'textconv', '--', file]);
  expect(stdout).toBe('one\ntwo\n');
  const dashed = await streams(run.command!, ['version', 'textconv', '--', '-x.scriv/a.rtf']);
  expect(dashed.stderr).toContain('There is no file or folder at -x.scriv/a.rtf.');
});

it('prints the titles of a .scrivx file', async () => {
  const dir = project();
  const file = fs.readdirSync(dir).find((name) => name.endsWith('.scrivx'))!;
  const { stdout, exit } = await textconv(path.join(dir, file));
  expect(stdout).toContain('\n## Chapter 1\nid: "A"\n');
  expect(exit).toBe(EXIT.done);
});

it('prints a file that it cannot read as it is, says so, and does not stop git', async () => {
  const dir = project();
  for (const name of ['content.rtf', 'Notes.scrivx']) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, '<<<<<<< ours\none\n');
    expect(await textconv(file)).toEqual({
      stdout: '<<<<<<< ours\none\n',
      stderr: `scriv-tools version textconv could not read ${file}, so it printed the file as it is.\n`,
      exit: EXIT.done,
    });
  }
});

it('prints nothing for an empty file, which is a side of a diff that git has no file for', async () => {
  const file = path.join(project(), 'Empty.scrivx');
  fs.writeFileSync(file, '');
  expect(await textconv(file)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
});
