import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { Tool } from '@magicians/command-line/tool';
import { refused, streams } from '../../test/cli-streams.ts';
import { atTerminal, terminalBack } from '../../test/typed-terminal.ts';
import { DISK_FOLDER, filesOnDisk, putOnDisk } from '../../test/memory-node-fs.ts';

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);
// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

const ran = (...args: string[]) => streams(run.command!, args);

let dir: string;
/** The files of the project that each test starts from. */
let made: ReadonlyMap<string, Uint8Array>;

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

/** A project with one more of each part that a command can remove. */
beforeAll(async () => {
  dir = (await ran('project', 'new', 'Docs', '--folder', DISK_FOLDER)).stdout.trim();
  const added = [
    ['field', 'add', dir, 'Place'],
    ['field', 'add', dir, 'Kind', '--type', 'List'],
    ['field', 'choice', dir, 'kind', 'Talk', '--add'],
    ['section-type', 'add', dir, 'Glossary'],
    ['label', 'add', dir, 'Urgent'],
    ['status', 'add', dir, 'Sent'],
    ['style', 'add', dir, 'Aside', '--type', 'Para'],
    ['format', 'layout', dir, 'Spare', '--add'],
    ['format', 'style', dir, 'Aside', '--add', 'Para'],
    ['format', 'metadata', dir, '--key', 'Author', '--value', 'A'],
  ];
  for (const args of added) {
    await ran(...args);
  }
  made = filesOnDisk();
});

beforeEach(() => {
  putOnDisk(made);
});

afterEach(terminalBack);

const REMOVALS: [string, string[]][] = [
  ['the custom field "Place", and its value from all items', ['field', 'remove', 'place']],
  [
    'the values of the custom field "Place" in all items',
    ['field', 'set', 'place', '--type', 'Date'],
  ],
  [
    'the choice "Talk", also from the items that have it',
    ['field', 'choice', 'kind', 'Talk', '--remove'],
  ],
  [
    'the section type "Glossary", also from the items, binder levels and layouts that have it',
    ['section-type', 'remove', 'Glossary'],
  ],
  ['the label "Urgent", also from the items that have it', ['label', 'remove', 'Urgent']],
  ['the status "Sent", also from the items that have it', ['status', 'remove', 'Sent']],
  ['the style "Aside"', ['style', 'remove', 'Aside']],
  ['the section layout "Spare"', ['format', 'layout', 'Spare', '--remove']],
  ['the style "Aside" of the compile format', ['format', 'style', 'Aside', '--remove']],
  ['all the metadata of the project', ['format', 'metadata', '--clear']],
];

describe('a command that removes what nobody can bring back', () => {
  it.each(REMOVALS)('asks before it deletes %s', async (what, [group, name, ...rest]) => {
    const command = [group!, name!, dir, ...rest];
    const why = await refused(ran(...command, '--no-input'));
    expect(why).toContain('Nothing changed, because --no-input turns off the question.');
    expect(await refused(ran(...command))).toContain(
      'To go ahead, run the command again with --yes.',
    );
    atTerminal(true, 'n');
    const answered = await refused(ran(...command));
    expect(answered).toContain(`Delete ${what}? You cannot undo a delete. [y/N] `);
    expect(answered).toContain('because the answer was no');
    expect(filesOnDisk()).toEqual(made);
    expect(await ran(...command, '--dry-run')).toMatchObject({ exit: EXIT.done });
    expect(filesOnDisk()).toEqual(made);
    expect(await ran(...command, '--yes')).toMatchObject({ exit: EXIT.done });
    expect(filesOnDisk()).not.toEqual(made);
  });

  it('asks nothing where the project has no metadata to remove', async () => {
    const clear = ['format', 'metadata', dir, '--clear'];
    await ran(...clear, '--yes');
    expect(await ran(...clear, '--no-input')).toMatchObject({ exit: EXIT.done });
  });
});
