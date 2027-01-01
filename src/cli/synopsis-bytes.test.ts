/** What the commands that read an item say of a synopsis whose bytes are not UTF-8. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { streams } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// The disk is in memory: each call in its folder is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

const WARNING =
  'The synopsis of "Chapter" (A) holds bytes that are not UTF-8, in Files/Data/A/synopsis.txt. scriv-tools does not write over that file. Save the file in UTF-8.\n';

/** A project of two items, where the synopsis file of the first holds a byte that is not UTF-8. */
function project(): string {
  const dir = fixtureOnDisk({
    items: [
      { id: 'A', title: 'Chapter', text: 'Words.', synopsis: 'In short.' },
      { id: 'B', title: 'Other', text: 'More.', synopsis: 'Fine.' },
    ],
  });
  fs.writeFileSync(path.join(dir, 'Files/Data/A/synopsis.txt'), Uint8Array.from([0x49, 0xff]));
  return dir;
}

describe('a synopsis whose bytes are not UTF-8', () => {
  it('gives a warning from item read, which still prints the text', async () => {
    const dir = project();
    const read = await streams(run.command!, ['item', 'read', dir, 'id:A']);
    expect(read).toMatchObject({ exit: EXIT.done, stderr: WARNING });
    expect(read.stdout).toContain('Words.');
    expect((await streams(run.command!, ['item', 'read', dir, 'id:B'])).stderr).toBe('');
  });

  it('gives a warning from item read --notes', async () => {
    const read = await streams(run.command!, ['item', 'read', project(), 'id:A', '--notes']);
    expect(read).toMatchObject({ exit: EXIT.done, stderr: WARNING });
  });

  it('gives a warning from item export for each such item, and writes the files', async () => {
    const dir = project();
    const output = path.join(path.dirname(dir), 'out');
    const exported = await streams(run.command!, [
      'item',
      'export',
      dir,
      'path:Draft',
      '-o',
      output,
    ]);
    expect(exported.exit).toBe(EXIT.done);
    expect(exported.stderr).toBe(WARNING);
    expect(fs.existsSync(`${output}.md`)).toBe(true);
  });
});
