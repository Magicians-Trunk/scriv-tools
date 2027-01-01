import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import type { Tool } from '@magicians/command-line/tool';

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** Item A's RTF, once the command line exports it, a test changes a form of it, and it comes back. */
async function imported(
  form: 'md' | 'json',
  change: (text: string) => string,
  text = 'one two',
): Promise<string> {
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] });
  const out = path.join(path.dirname(dir), 'Out');
  fs.mkdirSync(out);
  await streams(run.command!, ['item', 'export', dir, 'id:A', '-o', path.join(out, 'a')]);
  const file = path.join(out, `a.${form}`);
  fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
  await streams(run.command!, ['item', 'import', dir, 'id:A', file]);
  return fs.readFileSync(path.join(dir, 'Files', 'Data', 'A', 'content.rtf'), 'latin1');
}

// Scrivener writes a line break as `leftovers.scriv` holds it: `\uc0\u8232 `.
describe('item import of a line feed inside a paragraph', () => {
  it('writes a line break for one in the structured form', async () => {
    const rtf = await imported('json', (text) => text.replace('one two', 'one\\ntwo'));
    expect(rtf).toMatch(/one(?:\\uc0)?\\u8232 \??two/);
    expect(rtf).not.toContain('\\u10 ');
  });

  it('writes a space for a wrapped line of Markdown', async () => {
    const rtf = await imported('md', (text) => text.replace('one two', 'one two\nthree'));
    expect(rtf).toContain('one two three');
    expect(rtf).not.toContain('\\u10 ');
  });

  it('keeps one that the item holds, where the Markdown changes another word', async () => {
    const held = String.raw`one\uc0\u10 two three`;
    const rtf = await imported('md', (text) => text.replace('three', 'four'), held);
    expect(rtf).toMatch(/one(?:\\uc0)?\\u10 \??two four/);
  });
});
