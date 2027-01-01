/** The commands that ask the disk of an image outside the project for an answer before they read it. */
import * as childProcess from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { afterEach, beforeAll, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';

// The disk is in memory: each call in its folder is answered there.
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

afterEach(() => void vi.restoreAllMocks());

it.each([
  ['project compile', (dir: string, to: string) => ['project', 'compile', dir, '-o', `${to}.md`]],
  ['item export', (dir: string, to: string) => ['item', 'export', dir, 'id:A', '-o', to]],
])('%s asks for the image in one process of its own', async (_name, line) => {
  const folder = scratchFolder('scriv-asked-disks');
  const image = path.join(folder, 'shot.png');
  fs.writeFileSync(image, 'bytes');
  const text = String.raw`\{$SCRImageLink[w:1;h:1]=${image}\}`;
  const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text }] });
  const started = vi.spyOn(childProcess, 'execFile');
  const { exit } = await streams(run.command!, line(dir, path.join(folder, 'out')));
  expect(exit).toBe(EXIT.done);
  expect(started.mock.calls.map(([program]) => program)).toEqual([process.execPath]);
});
