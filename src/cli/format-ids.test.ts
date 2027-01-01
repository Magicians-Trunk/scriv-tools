import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Tool } from '@magicians/command-line/tool';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { streams } from '../../test/cli-streams.ts';
import { dir, FORMAT, newProjectEachTest, shown, stdout } from '../../test/format-commands.ts';
import { PROJECT_FORMATS } from '../compile/compile-format.ts';
import { FIX_IDS, SHARES_ID } from './format-list.ts';
import { NONE_SHARE } from './format-ids.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./whole.ts');
});

newProjectEachTest(() => run.command!);

/** The CLI's output for these arguments. */
const ran = (...rawArgs: string[]) => streams(run.command!, rawArgs);

/** The project's own file, which each save stamps. */
const scrivx = () => path.join(dir, 'Docs.scrivx');

/** The project's compile settings, which a fix writes when it changes the project's choices. */
const compileXml = () => path.join(dir, 'Settings', 'compile.xml');

/** The folder of the project's compile formats. */
const formatsFolder = () => path.join(dir, ...PROJECT_FORMATS);

/** The file of the project's format, as `format show` gives it. */
const formatFile = async () => (await shown(FORMAT)).file;

/** Copies a format's file by hand, as a copy in the Finder does: the copy has its ID. */
function copyByHand(file: string): string {
  const copy = path.join(formatsFolder(), 'Copy.scrformat');
  fs.copyFileSync(file, copy);
  return copy;
}

describe('format list', () => {
  it('marks no format while each has an ID of its own', async () => {
    const file = await formatFile();
    const { stdout: out, stderr } = await ran('format', 'list', dir);
    expect(out).toBe(`${FORMAT}\t${file}\n`);
    expect(stderr).toBe('');
    expect(JSON.parse(await stdout('format', 'list', dir, '--json'))).toEqual([
      { name: FORMAT, file, sharesId: false },
    ]);
  });

  it('marks each format that shares its ID, and says how to fix them', async () => {
    const file = await formatFile();
    const copy = copyByHand(file);
    const { stdout: out, stderr } = await ran('format', 'list', dir);
    expect(out).toBe(`${FORMAT}\t${copy}\t${SHARES_ID}\n${FORMAT}\t${file}\t${SHARES_ID}\n`);
    expect(stderr).toBe(`${FIX_IDS}\n`);
    expect(JSON.parse(await stdout('format', 'list', dir, '--json'))).toEqual([
      { name: FORMAT, file: copy, sharesId: true },
      { name: FORMAT, file, sharesId: true },
    ]);
  });
});

describe('format fix-ids', () => {
  it('gives each format that shares its ID a new one, and says what the project lost and uses', async () => {
    const file = await formatFile();
    const copy = copyByHand(file);
    const { stdout: out, stderr } = await ran('format', 'fix-ids', dir);
    expect(out.split('\n').filter(Boolean).toSorted()).toEqual(
      [copy, file, scrivx(), compileXml()].toSorted(),
    );
    expect(stderr).toBe(
      `The section types no longer have the layouts the project gave "${FORMAT}", "${FORMAT}", as each has a new ID. Give them again with scriv-tools format assign.\n` +
        `The project's last-used format is now "${FORMAT}", under its new ID.\n`,
    );
    // The last-used format is the first in the list, Copy, so a command with no format finds it.
    expect((await shown()).file).toBe(copy);
    const listed = JSON.parse(await stdout('format', 'list', dir, '--json'));
    expect(listed.map(({ sharesId }: { sharesId: boolean }) => sharesId)).toEqual([false, false]);
    expect(Object.values((await shown(file)).sectionTypes)).toEqual([]);
  });

  it('writes nothing with --dry-run, and gives the files as JSON', async () => {
    const file = await formatFile();
    const copy = copyByHand(file);
    const before = fs.readFileSync(file);
    const result = JSON.parse(await stdout('format', 'fix-ids', dir, '--dry-run', '--json'));
    expect(result).toMatchObject({ dryRun: true, removed: [] });
    expect(result.written.toSorted()).toEqual([copy, file, scrivx(), compileXml()].toSorted());
    expect(fs.readFileSync(file)).toEqual(before);
    expect(fs.readFileSync(copy)).toEqual(before);
  });

  it('writes nothing, and says so, when no two formats share an ID', async () => {
    const { stdout: out, stderr } = await ran('format', 'fix-ids', dir);
    expect(out).toBe('');
    expect(stderr).toBe(`${NONE_SHARE}\n`);
    expect(JSON.parse(await stdout('format', 'fix-ids', dir, '--json'))).toEqual({
      dryRun: false,
      written: [],
      removed: [],
      warnings: [NONE_SHARE],
    });
  });
});
