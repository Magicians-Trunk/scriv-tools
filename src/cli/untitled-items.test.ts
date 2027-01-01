/** What the binder commands call an item with no title: the name that `item find` gives it. */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { GroupedTool } from '@magicians/command-line/tool';
import { streams, terminal, told } from '../../test/cli-streams.ts';
import { fixtureOnDisk } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { filesOnDisk } from '../../test/memory-node-fs.ts';
import { addSnapshot, SNAPSHOT_DATE_EXAMPLE } from '../project/snapshots.ts';

const run = vi.hoisted(() => ({ command: undefined as GroupedTool | undefined }));

// The disk is in memory: each call in its folder is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
  // The command line loads each group of commands as it first runs one, which no test is to wait for.
  await import('./binder.ts');
});

const { isTTY } = process.stderr;

afterEach(() => {
  process.stderr.isTTY = isTTY;
  vi.restoreAllMocks();
});

/** A project whose items have no title: some empty, one with text and one with a synopsis. */
const untitled = () =>
  fixtureOnDisk({
    items: [
      { id: 'EMPTY' },
      { id: 'FOLDER', type: 'Folder', children: [{ id: 'INSIDE' }] },
      { id: 'WORDS', text: 'First words' },
      { id: 'MEDIA', type: 'Other', synopsis: 'A drawing' },
    ],
    topLevel: [
      {
        id: 'TRASH',
        title: 'Trash',
        type: 'TrashFolder',
        children: [{ id: 'GONE' }, { id: 'GONE-WORDS', text: 'Last words' }],
      },
    ],
  });

/** A project to copy the item SCENE from. */
const source = () => fixtureOnDisk({ items: [{ id: 'SCENE', title: 'Scene' }] });

/** A place that no item of the projects has. */
const PAST_THE_END = 9;
const AT_PAST_THE_END = ['--index', String(PAST_THE_END)];
const NO_PLACE = `"First words" has no place ${PAST_THE_END} among its items.`;

/** A project whose item SCENE has no title, text, and a value in the field Ready. */
const untitledSource = () =>
  fixtureOnDisk({
    items: [{ id: 'SCENE', text: 'Opening words', custom: { ready: 'Yes' } }],
  });

/** A project to copy into, whose own item SCENE has no title and other text. */
const targetWith = (options: Omit<FixtureOptions, 'items'>) =>
  fixtureOnDisk({ items: [{ id: 'SCENE', text: 'Other words' }], ...options });

describe('a command that refuses an item with no title', () => {
  it.each([
    [['item', 'trash', 'id:GONE'], '"Untitled Document" is in the Trash already.'],
    [['item', 'trash', 'id:GONE-WORDS'], '"Last words" is in the Trash already.'],
    [['item', 'delete', 'id:WORDS', '--yes'], '"First words" is not in the Trash.'],
    [
      ['item', 'move', 'id:FOLDER', '--to', 'id:INSIDE'],
      '"Untitled Folder" cannot move inside itself.',
    ],
    [['item', 'move', 'id:EMPTY', '--to', 'id:WORDS', ...AT_PAST_THE_END], NO_PLACE],
    [['item', 'add', 'id:WORDS', ...AT_PAST_THE_END], NO_PLACE],
    [
      ['item', 'convert', 'id:MEDIA', '--to', 'folder'],
      '"A drawing" is neither a text nor a folder',
    ],
  ])('names it as item find does: %j', async ([group, command, ...rest], said) => {
    const dir = untitled();
    const before = filesOnDisk();
    const stderr = await told(run.command!, [group!, command!, dir, ...rest], EXIT.failed);
    expect(stderr.slice(0, said.length)).toBe(said);
    expect(filesOnDisk()).toEqual(before);
  });

  it('names the item that a copy goes under', async () => {
    const args = ['item', 'copy', source(), 'id:SCENE', untitled(), '--to', 'id:WORDS'];
    const stderr = await told(run.command!, [...args, ...AT_PAST_THE_END], EXIT.failed);
    expect(stderr.slice(0, NO_PLACE.length)).toBe(NO_PLACE);
  });

  it.each([
    [
      'a custom field of another type',
      () =>
        targetWith({
          scrivx: (scrivx) =>
            void (scrivx.customFields = [{ id: 'r', type: 'Text', title: 'Ready' }]),
        }),
      '"Opening words" uses the custom field "Ready", a Checkbox field',
    ],
    [
      'no compile format for its section type',
      () => targetWith({ neverCompiled: true }),
      '"Opening words" uses the section type "Section"',
    ],
  ])('names the item to copy, for a target with %s', async (_target, target, said) => {
    const args = ['item', 'copy', untitledSource(), 'id:SCENE', target(), '--to', 'id:DRAFT'];
    const stderr = await told(run.command!, args, EXIT.failed);
    expect(stderr.slice(0, said.length)).toBe(said);
  });
});

describe('a question before a delete of an item with no title', () => {
  it.each([
    ['delete', () => ['item', 'delete', untitled(), 'id:GONE-WORDS'], 'Last words'],
    [
      'copy',
      () => ['item', 'copy', source(), 'id:SCENE', untitled(), '--replace', 'id:WORDS'],
      'First words',
    ],
  ])('names it as item find does: %s', async (_command, args, title) => {
    terminal('n');
    process.stderr.isTTY = true;
    const { stderr } = await streams(run.command!, args());
    expect(stderr).toContain(`Delete "${title}" and all items under it`);
  });

  it('names the item of a snapshot as item find does', async () => {
    terminal('n');
    process.stderr.isTTY = true;
    const dir = untitled();
    const date = SNAPSHOT_DATE_EXAMPLE;
    await addSnapshot(dir, 'WORDS', { title: 'Draft one', date }, '{\\rtf1 First}');
    const { stderr } = await streams(run.command!, ['snapshot', 'delete', dir, 'id:WORDS', date]);
    expect(stderr).toContain(`the snapshot dated "${date}" of "First words"`);
  });
});
