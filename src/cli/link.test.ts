import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { streams, terminal } from '../../test/cli-streams.ts';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { guardHost } from '@magicians/test-utils/host-guard';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

let root: string;
let bin: string;
let target: string;

/** scriv-tools' own command line, as a person runs it. */
let tool: Tool;

beforeAll(async () => {
  guardHost(() => undefined);
  tool = (await import('./main.ts')).tool;
});

/** Runs `scriv-tools link <rawArgs>`, with what it wrote. */
const link = (...rawArgs: string[]) => streams(tool, ['link', ...rawArgs]);

const linkPath = () => path.join(bin, 'scriv-tools');

describe('scriv-tools link', () => {
  let ran: string | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-link-'));
    bin = path.join(root, 'bin');
    target = path.join(root, 'release', 'scriv-tools.mjs');
    fs.mkdirSync(path.dirname(target));
    fs.writeFileSync(target, '#!/usr/bin/env node\n');
    ran = process.argv[1];
    process.argv[1] = target;
    vi.stubEnv('PATH', bin);
    vi.stubEnv('SHELL', '/bin/zsh');
    vi.stubEnv('HOME', root);
    terminal();
  });

  afterEach(() => {
    process.argv[1] = ran!;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('links the scriv-tools that is running into the folder given, by the name scriv-tools', async () => {
    const { stdout, stderr } = await link('--dir', bin, '--yes');
    expect(stderr).toBe('');
    expect(stdout).toBe(
      `Makes the folder ${bin}\nLinks ${linkPath()} -> ${target}\nLinked ${linkPath()}\n`,
    );
    expect(fs.readlinkSync(linkPath())).toBe(target);
  });

  it('names scriv-tools where a file is in the way', async () => {
    fs.mkdirSync(bin);
    fs.writeFileSync(linkPath(), 'other\n');
    const { stderr, exit } = await link('--dir', bin, '--yes');
    expect(stderr).toContain('Use --replace to replace it with a link to this scriv-tools.');
    expect(exit).toBe(EXIT.alreadyThere);
  });

  it('changes nothing without --yes when there is no terminal to ask, and fails', async () => {
    const { stderr, exit } = await link('--dir', bin);
    expect(stderr).toContain('Nothing changed, because there is no terminal for the question.');
    expect(fs.existsSync(bin)).toBe(false);
    expect(exit).toBe(EXIT.failed);
  });

  it('refuses a word after link, which takes no argument, before it changes anything, and exits 2', async () => {
    expect(await link('extra', '--dir', bin, '--yes')).toEqual({
      stdout: '',
      stderr:
        'scriv-tools link takes no argument, so it does not take extra. Leave out that word.\n\n' +
        'Run scriv-tools link --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
    expect(fs.existsSync(bin)).toBe(false);
  });

  it('refuses an empty --dir, which names no folder, changes nothing, and exits 2', async () => {
    // An empty folder resolves to the current folder, which stays on the disk in memory.
    vi.spyOn(process, 'cwd').mockReturnValue(root);
    expect(await link('--dir=', '--yes')).toEqual({
      stdout: '',
      stderr:
        '--dir is wrong: it takes a folder, not empty text.\n\n' +
        '  --dir  The bin folder for the link. If you do not give it, the folder is .local/bin in your home folder.\n\n' +
        'Run scriv-tools link --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
    expect(fs.existsSync(path.join(root, 'scriv-tools'))).toBe(false);
  });
});
