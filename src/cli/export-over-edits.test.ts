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
  await import('./binder.ts');
});

/** Runs a command that says nothing on stderr. */
async function done(args: string[]) {
  expect(await streams(run.command!, args)).toMatchObject({ stderr: '', exit: EXIT.done });
}

/** Edits a file by hand. */
function edit(file: string, from: string, to: string) {
  const text = fs.readFileSync(file, 'utf8');
  expect(text).toContain(from);
  fs.writeFileSync(file, text.replace(from, to));
}

/** A project and the two files of an export of its item, with what runs a command on them. */
async function exported() {
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
  const out = path.join(scratchFolder('over-edits'), 'a');
  const command = ['item', 'export', dir, 'id:A', '-o', out];
  await done(command);
  const read = () => [`${out}.md`, `${out}.json`].map((file) => fs.readFileSync(file, 'utf8'));
  return { dir, out, command, read };
}

/** What the command says of a file that holds text of a person's own. */
const kept = (file: string) =>
  `${file} holds text that is not in the project, so the command wrote nothing. Import the file first, give --output another path, or add --replace to replace the file.`;

describe('item export over the files of an export', () => {
  it.each(['md', 'json'])('keeps a .%s file that a person edited', async (extension) => {
    const { out, command, read } = await exported();
    edit(`${out}.${extension}`, 'one', 'one, by hand');
    const edited = read();
    expect(await told(run.command!, command, EXIT.failed)).toContain(kept(`${out}.${extension}`));
    expect(read()).toEqual(edited);
  });

  it('replaces an edited file with --replace', async () => {
    const { out, command, read } = await exported();
    const before = read();
    edit(`${out}.md`, 'one', 'one, by hand');
    edit(`${out}.json`, 'one', 'one, by hand');
    await done([...command, '--replace']);
    expect(read()).toEqual(before);
  });

  it('replaces a file that nobody edited, also where the project changed since', async () => {
    const { dir, out, command, read } = await exported();
    fs.copyFileSync(`${out}.md`, `${out}-2.md`);
    edit(`${out}-2.md`, 'one', 'two');
    await streams(run.command!, ['item', 'import', dir, 'id:A', `${out}-2.md`]);
    await done(command);
    for (const text of read()) {
      expect(text).toContain('two');
    }
  });

  it.each(['md', 'json'])('replaces a .%s file whose edits the project has', async (extension) => {
    const { dir, out, command, read } = await exported();
    const file = `${out}.${extension}`;
    edit(file, 'one', 'two');
    await streams(run.command!, ['item', 'import', dir, 'id:A', file]);
    await done(command);
    for (const text of read()) {
      expect(text).toContain('two');
    }
  });

  it.each([
    ['md', 'My own notes.\n'],
    ['json', '{ "mine": true }\n'],
    ['json', 'no JSON\n'],
  ])('keeps a .%s file that no export wrote: %s', async (extension, text) => {
    const { out, command } = await exported();
    const file = `${out}.${extension}`;
    fs.writeFileSync(file, text);
    expect(await told(run.command!, command, EXIT.failed)).toContain(kept(file));
    expect(fs.readFileSync(file, 'utf8')).toBe(text);
  });

  it.each<[string, (form: Record<string, unknown>) => void]>([
    ['another title', (form) => void (form.title = 'My title')],
    ["a key of a person's own", (form) => void (form.note = 'check this')],
  ])('keeps a .json file with %s, which no import takes', async (_, change) => {
    const { out, command } = await exported();
    const file = `${out}.json`;
    const form = JSON.parse(fs.readFileSync(file, 'utf8'));
    change(form[0]);
    fs.writeFileSync(file, JSON.stringify(form));
    expect(await told(run.command!, command, EXIT.failed)).toContain(kept(file));
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(form);
  });

  it('keeps a .json file with a paragraph that no import can read', async () => {
    const { out, command } = await exported();
    const file = `${out}.json`;
    const form = JSON.parse(fs.readFileSync(file, 'utf8'));
    form[0].paragraphs = ['by hand'];
    fs.writeFileSync(file, JSON.stringify(form));
    expect(await told(run.command!, command, EXIT.failed)).toContain(kept(file));
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(form);
  });

  it.each([
    ['holds no items', '{ "mine": true }'],
    ['has a paragraph with no text', '[{ "item": "A", "paragraphs": ["by hand"] }]'],
  ])('stops an import of JSON that %s', async (_, json) => {
    const { dir, out } = await exported();
    fs.writeFileSync(`${out}.json`, json);
    const command = ['item', 'import', dir, 'id:A', `${out}.json`];
    expect(await told(run.command!, command, EXIT.failed)).toContain(
      `${out}.json does not hold the items of an export.`,
    );
  });

  it('keeps a file whose compiled text a person edited', async () => {
    const { out, command } = await exported();
    const file = `${out}.json`;
    const form = JSON.parse(fs.readFileSync(file, 'utf8'));
    form[0].compiled.pieces = ['by hand'];
    fs.writeFileSync(file, JSON.stringify(form));
    expect(await told(run.command!, command, EXIT.failed)).toContain(kept(file));
  });
});
