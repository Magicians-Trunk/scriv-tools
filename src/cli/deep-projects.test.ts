import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import type { ItemSpec } from '../../test/binder-items.ts';
import { streams, told } from '../../test/cli-streams.ts';
import { scratchFolder } from '../../test/disk-repos.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import { MOST_GROUPS } from '../rtf/rtf-syntax.ts';
import { MOST_NESTED } from '../xml/xml.ts';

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
  await import('./whole.ts');
});

/** An item under an item, this many times. */
const under = (depth: number): ItemSpec =>
  Array.from({ length: depth }).reduce<ItemSpec>(
    (inner, _, at) => ({ id: `L${at}`, title: `L${at}`, text: 'words', children: [inner] }),
    { id: 'LAST', title: 'Last', text: 'the last words' },
  );

/** Text in groups, one in another. */
const grouped = (depth: number) => `${'{'.repeat(depth)}deep${'}'.repeat(depth)}`;

const compile = (dir: string) => ['project', 'compile', dir];

describe('a project that nests deep', () => {
  it('compiles a binder of 60 levels, and text in 60 groups', async () => {
    const dir = fixtureOnDisk({ items: [under(60), { id: 'A', title: 'A', text: grouped(60) }] });
    const { stdout, exit } = await streams(run.command!, compile(dir));
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain('the last words');
    expect(stdout).toContain('deep');
  });

  it('names the project file of a binder with too many levels', async () => {
    const dir = fixtureOnDisk({ items: [under(MOST_NESTED / 2)] });
    const said = await told(run.command!, compile(dir), EXIT.failed);
    expect(said).toContain(`.scrivx: it nests more than ${MOST_NESTED} elements, one in another`);
  });

  it('names the file of text in too many groups', async () => {
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: grouped(20_000) }] });
    expect(await told(run.command!, compile(dir), EXIT.failed)).toContain(
      `scriv-tools cannot read ${path.join(dir, 'Files/Data/A/content.rtf')}: the RTF nests more than ${MOST_GROUPS} groups, one in another.`,
    );
  });

  it('names the file of an included text in too many groups', async () => {
    const file = path.join(scratchFolder('deep'), 'deep.rtf');
    fs.writeFileSync(file, `{\\rtf1 ${grouped(MOST_GROUPS)}}`);
    const dir = fixtureOnDisk({ items: [{ id: 'A', title: 'A', text: `<$include:${file}>` }] });
    expect(await told(run.command!, compile(dir), EXIT.failed)).toContain(
      `scriv-tools cannot read ${file}: the RTF nests`,
    );
  });
});
