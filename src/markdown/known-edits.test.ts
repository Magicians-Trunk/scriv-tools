import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import type { Blank } from '../../test/ingested-folder.ts';
import { FILE, itemTexts, knownEdit } from '../../test/known-edits.ts';
import type { KnownEdit } from '../../test/known-edits.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** Seeds whose edits need a rule that few others do, from a run of some thousands. */
const RARE = [307, 342, 490];

/** The seeds from 0 up to a number, and the rare ones. */
const seedsTo = (count: number) => [...Array.from({ length: count }, (_, seed) => seed), ...RARE];

/** The seeds whose edit stays out in part, since nothing in the file tells which item it is of. */
const KEPT = {
  ingest: new Set([5, 9, 10, 11, 16, 19, 24, 25, 30, 31, 36, 41, 45, 46, 50, 60, 65, 307, 490]),
  uncompile: new Set([5, 9, 10, 11, 16, 19, 24, 25, 26, 307, 490]),
};

/** Whether a text is some texts side by side, one of each list. */
const isJoined = (text: string, [first, ...rest]: readonly (readonly string[])[]): boolean =>
  first === undefined
    ? text === ''
    : first.some(
        (each) => text.startsWith(each) && isJoined(text.slice(each.length).trimStart(), rest),
      );

/**
 * The items whose text is not what their own edits give, with each of them in or out. So no text is there
 * twice, and no word that the file does not hold there. New text above the first paragraph of an item can
 * go to the item above it, where a line names both.
 */
function misplaced(
  got: readonly string[],
  { was, partly, isAbove }: Pick<KnownEdit, 'was' | 'partly' | 'isAbove'>,
  right: readonly string[],
  said: readonly string[],
): string[] {
  const canHold = was.map((text, at) => (right[at] === text ? [text] : partly[at]!));
  const isBeside = isAbove && said.some((line) => line.includes(' can be the end of '));
  return isBeside && isJoined(got.filter((text) => text !== '').join(' '), canHold)
    ? []
    : got.filter((text, at) => !canHold[at]!.includes(text));
}

describe('item ingest: an edit of made-up items with a known result', () => {
  it.each(seedsTo(70))('goes to its own item, or stays out with its name: %i', async (seed) => {
    const known = await knownEdit(seed);
    const { project, file, right, isOutEdited } = known;
    const result = await again(project, { [FILE]: file });
    const got = await itemTexts(project);
    const said = [...result.leftOut, ...result.standing, ...result.writtenOtherwise];
    expect(misplaced(got, known, right, said)).toEqual([]);
    expect({ seed, isKept: got.join('\n') !== right.join('\n') }).toEqual({
      seed,
      isKept: KEPT.ingest.has(seed),
    });
    expect(said.length > 0 || !(isOutEdited || KEPT.ingest.has(seed))).toBe(true);
    await again(project, { [FILE]: file });
    expect(await itemTexts(project)).toEqual(got);
  });
});

describe('project uncompile: an edit of made-up items with a known result', () => {
  it.each(seedsTo(30))('goes to its own item, or stays out with its name: %i', async (seed) => {
    const known = await knownEdit(seed);
    const { project, committed, file, all } = known;
    const edited = { [FILE]: file };
    const result = await uncompiled(project, edited, undefined, undefined, committed);
    const got = await itemTexts(project);
    const said = [...result.leftOut, ...result.standing, ...result.otherwise];
    expect(misplaced(got, known, all, said)).toEqual([]);
    expect({ seed, isKept: got.join('\n') !== all.join('\n') }).toEqual({
      seed,
      isKept: KEPT.uncompile.has(seed),
    });
    expect(said.length > 0 || !KEPT.uncompile.has(seed)).toBe(true);
  });
});

describe('an edit of made-up items, in a file with a line of the format changed too', () => {
  const COMMANDS = [
    {
      command: 'item ingest',
      take: async (project: Blank, file: string) => {
        const { leftOut, standing, writtenOtherwise } = await again(project, { [FILE]: file });
        return [...leftOut, ...standing, ...writtenOtherwise];
      },
      rightOf: ({ right }: KnownEdit) => right,
    },
    {
      command: 'project uncompile',
      take: async (project: Blank, file: string, committed: Blank) => {
        const edited = { [FILE]: file };
        const result = await uncompiled(project, edited, undefined, undefined, committed);
        return [...result.leftOut, ...result.standing, ...result.otherwise];
      },
      rightOf: ({ all }: KnownEdit) => all,
    },
  ];

  describe.each(COMMANDS)('$command', ({ take, rightOf }) => {
    it.each(
      ([true, 'crowded'] as const).flatMap((mark) =>
        Array.from({ length: 40 }, (_, seed) => ({ mark, seed })),
      ),
    )('puts that line in no item, and names it: $seed, $mark', async ({ mark, seed }) => {
      const known = await knownEdit(seed, mark);
      const said = await take(known.project, known.file, known.committed);
      expect(misplaced(await itemTexts(known.project), known, rightOf(known), said)).toEqual([]);
      expect(said.length > 0 || !known.isMarkChanged).toBe(true);
    });
  });
});
