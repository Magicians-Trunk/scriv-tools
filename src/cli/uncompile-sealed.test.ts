/** An ID of a fix holds what the project and the file had when a run named it, and works for nothing else. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { EXIT } from '@magicians/command-line/exit-codes';
import { edit, ITEMS, scrivTools } from '../../test/committed-files.ts';
import type { committed } from '../../test/committed-files.ts';
import { fixesOf, KINDS, oneFile } from '../../test/fix-kinds.ts';
import { filesOnDisk } from '../../test/memory-node-fs.ts';
import { bare } from '../../test/round-trip.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

afterEach(() => {
  vi.restoreAllMocks();
});

/** A made project, with where its compile writes. */
type Made = Awaited<ReturnType<typeof committed>>;

/** The project of a kind of change. */
const madeOf = (name: string) => KINDS.find(([kind]) => kind === name)![2];

/** Two halves of what may be one move, where the first place can't map back. */
const twoPlaces = oneFile(
  [{ ...ITEMS[0]!, text: 'The quick brown fox runs over the lazy dog' }, ITEMS[1]!],
  bare,
  ['The quick brown fox runs over the lazy dog', '<div>html</div>'],
  ['Bee words', 'Bee words\n\nThe quick brown fox jumps over the lazy dog'],
);

/** Each kind of fix: its project, an item that it acts on with words of its text, and an edit of the file's side. */
const FIXES: [string, () => Promise<Made>, [string, string], [string, string]?][] = [
  ['trash', madeOf('a section that went to the Trash'), ['B', 'Bee words']],
  ['exclude', madeOf('a section left out'), ['B', 'Bee words']],
  ['rename', madeOf('a rename'), ['B', 'Bee words'], ['Other text', 'Another text']],
  ['replace', madeOf('a replaced item'), ['B', 'Bee words'], ['Other text', 'Another text']],
  [
    'heading-place',
    madeOf('the place of a heading'),
    ['B', 'Bee words'],
    ['New words', 'Newer words'],
  ],
  ['title-case', madeOf("a title's case"), ['B', 'Bee words'], ['New words', 'Newer words']],
  ['style', madeOf('a style'), ['B', 'Bee words'], ['In it', 'In there']],
  ['two-changes', twoPlaces, ['B', 'Bee words'], ['fox jumps', 'cat jumps']],
  [
    'link-item',
    madeOf('a link'),
    ['A', 'First words'],
    ['[here](b.md) words', '[here](b.md) text'],
  ],
  ['link-out', madeOf('a link that the compile writes as its words'), ['B', 'See ']],
];

/** Runs the uncompile of a project. */
const running =
  ({ dir, output }: Made) =>
  (...options: string[]) =>
    scrivTools('project', 'uncompile', dir, '-o', output, ...options);

/** Runs with a fix that a dry run named before `change`, and gives that run and the next dry run. */
async function late(made: Made, kind: string, change: () => void) {
  const run = running(made);
  const given = await fixesOf(run, [kind]);
  change();
  const before = filesOnDisk();
  const { exit, stderr } = await run('--quiet', ...given);
  const isRefused = stderr.includes(`No change of the files has the fix ${given[1]!}.`);
  const isSame = isDeepStrictEqual(filesOnDisk(), before);
  return { late: { exit, isRefused, isSame }, asked: (await run('--dry-run')).stdout };
}

/** A run that stops at the fix, and writes nothing. */
const REFUSED = { exit: EXIT.usage, isRefused: true, isSame: true };

/** The file of an item's part, in a project. */
const partOf = ({ dir }: Made, item: string, name: string) =>
  path.join(dir, 'Files/Data', item, name);

describe('the ID of a fix', () => {
  it.each(FIXES)(
    "no longer works once the project's text changed, for %s",
    async (kind, make, [item, words]) => {
      const made = await make();
      const ran = await late(made, kind, () =>
        edit(partOf(made, item, 'content.rtf'), words, `Prose that only the project has. ${words}`),
      );
      expect(ran.late).toEqual(REFUSED);
      expect(ran.asked).toMatch(/The project has changes to ".*" that no commit has\./);
    },
  );

  it.each(FIXES.filter(([, , , change]) => change !== undefined))(
    "no longer works once the file's side changed, for %s",
    async (kind, make, _, change) => {
      const made = await make();
      const file = kind === 'link-item' ? path.join(made.output, 'a.md') : made.output;
      const ran = await late(made, kind, () => edit(file, ...change!));
      expect(ran.late).toEqual(REFUSED);
      expect(ran.asked).not.toContain('that no commit has');
    },
  );

  it.each([
    ['notes', 'notes.rtf', '{\\rtf1 New notes}'],
    ['synopsis', 'synopsis.txt', 'A new synopsis'],
  ])("no longer works once the item's %s changed", async (_, name, text) => {
    const made = await madeOf('a section that went to the Trash')();
    const ran = await late(made, 'trash', () => fs.writeFileSync(partOf(made, 'B', name), text));
    expect(ran.late).toEqual(REFUSED);
  });

  it("no longer works once the item's title changed", async () => {
    const made = await madeOf('a section that went to the Trash')();
    const binder = fs.readdirSync(made.dir).find((name) => name.endsWith('.scrivx'))!;
    const ran = await late(made, 'trash', () =>
      edit(path.join(made.dir, binder), '<Title>Beta</Title>', '<Title>Best</Title>'),
    );
    expect(ran.late).toEqual(REFUSED);
  });

  it('still works once another item changed', async () => {
    const made = await madeOf('a section that went to the Trash')();
    const run = running(made);
    const given = await fixesOf(run, ['trash']);
    edit(partOf(made, 'A', 'content.rtf'), 'First words', 'First words of the project');
    const ran = await run('--quiet', ...given);
    expect(ran.exit).toBe(EXIT.done);
    expect(ran.stderr).toContain(
      `The compile of the project differs from ${made.output}, first at line 3, by changes that the project or a tool made.`,
    );
  });
});
