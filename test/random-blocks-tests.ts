/** The tests of made-up files of blocks, for one command. */
import { describe, expect, it } from 'vite-plus/test';
import { BLOCK_EDITS, randomBlocks, SPACING_NAMES } from './random-blocks.ts';
import type { BlockResult } from './random-blocks.ts';

/** The seeds of the made-up files. */
const SEEDS = [9, 10, 11, 12];

/** The empty lines that end a file, with those of a quote. The command takes them for no difference. */
const FILE_END = /[>\s]*$/;

/** Whether other empty lines than those of the file, above its last words, have no line. */
const isUnnamed = ({ came, lines, gives, now }: BlockResult): boolean =>
  came === 'lines' &&
  lines.length === 0 &&
  gives.replace(FILE_END, '') !== now.replace(FILE_END, '');

/** Tests each edit of each made-up file, with the command that takes the changed file in. */
export function testRandomBlocks(command: 'item ingest' | 'project uncompile'): void {
  // The review of an ingest names its lines, and these results don't hold it.
  const namesLines = command === 'project uncompile';
  describe(`${command}: made-up files of blocks, set apart in each way`, () => {
    const cases = SPACING_NAMES.flatMap((spacing) =>
      BLOCK_EDITS.flatMap((kind) => SEEDS.map((seed) => ({ spacing, kind, seed }))),
    );

    it.each(cases)(
      'takes each edit in or names it, with the lists and tables of the file: $spacing, $kind, seed $seed',
      async ({ spacing, kind, seed }) => {
        const results = await randomBlocks(seed, 1, kind, spacing, command);
        expect(results.filter(({ came }) => came === 'silent')).toEqual([]);
        expect(results.filter(({ misnumbered }) => misnumbered.length > 0)).toEqual([]);
        expect(results.filter(({ hasTables }) => !hasTables)).toEqual([]);
        expect(results.filter((each) => namesLines && isUnnamed(each))).toEqual([]);
      },
    );

    it.each(
      (['spaced, typed', 'unspaced, typed'] as const).flatMap((spacing) =>
        SEEDS.map((seed) => [spacing, seed] as const),
      ),
    )(
      'takes in each delete in an item with an empty paragraph between its blocks: %s, seed %i',
      async (spacing, seed) => {
        const results = await randomBlocks(seed, 1, 'gone', spacing, command);
        expect(results.filter(({ came }) => came === 'named')).toEqual([]);
      },
    );
  });
}
