import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { FILE, itemTexts, knownEdit } from '../../test/known-edits.ts';
import type { KnownEdit } from '../../test/known-edits.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

/** Seeds whose edits need a rule that few others do, from a run of some thousands. */
const RARE = [144, 354, 388, 687, 878, 1128, 1448, 1682, 1733, 2059, 2293, 2402];

/** The seeds from 0 up to a number, and the rare ones. */
const seedsTo = (count: number) => [...Array.from({ length: count }, (_, seed) => seed), ...RARE];

/** The seeds whose edit stays out in part, since nothing in the file tells which item it is of. */
const KEPT = {
  ingest: new Set([9, 12, 49, 60, 354, 388, 687, 878, 1448, 1733, 2293]),
  uncompile: new Set([9, 12, 26, 354, 687, 878, 1448, 2293]),
};

/** The items whose text is not what their own edits give, with each of them in or out. */
const misplaced = (
  got: readonly string[],
  { was, partly }: Pick<KnownEdit, 'was' | 'partly'>,
  right: readonly string[],
) =>
  got.filter((text, at) =>
    right[at] === was[at] ? text !== was[at] : !partly[at]!.includes(text),
  );

describe('item ingest: an edit of made-up items with a known result', () => {
  it.each(seedsTo(70))('goes to its own item, or stays out with its name: %i', async (seed) => {
    const known = await knownEdit(seed);
    const { project, file, right, isOutEdited } = known;
    const result = await again(project, { [FILE]: file });
    const got = await itemTexts(project);
    const said = [...result.leftOut, ...result.standing, ...result.writtenOtherwise];
    expect(misplaced(got, known, right)).toEqual([]);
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
    expect(misplaced(got, known, all)).toEqual([]);
    expect({ seed, isKept: got.join('\n') !== all.join('\n') }).toEqual({
      seed,
      isKept: KEPT.uncompile.has(seed),
    });
    const said = [...result.leftOut, ...result.standing, ...result.otherwise];
    expect(said.length > 0 || !KEPT.uncompile.has(seed)).toBe(true);
  });
});
