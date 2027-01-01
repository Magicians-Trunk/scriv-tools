import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { memoryFiles } from '../project/memory-files.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** The file that the look for the compile's images cannot read. */
const LOCKED = '/work/Book.scriv/Files/Data/A/content.rtf';

vi.mock(import('../compile/compile.ts'), async (original) => ({
  ...(await original()),
  imagesRead: async () => {
    await memoryFiles([], [LOCKED]).promises.readFile(LOCKED);
    return [];
  },
}));

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./binder.ts');
});

describe('item export, where a read for its compiled text fails', () => {
  it('stops and names the file, and writes nothing', async () => {
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: 'one' }] });
    const out = path.join(fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-cli-')), 'out');
    const says = await told(run.command!, ['item', 'export', dir, 'id:A', '-o', out], EXIT.failed);
    expect(says).toContain(LOCKED);
    expect(fs.existsSync(`${out}.md`)).toBe(false);
  });
});
