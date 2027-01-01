import { describe, expect, it } from 'vite-plus/test';
import { LINK_EDITS, LINK_MODES, randomLinks } from '../../test/random-links.ts';
import type { LINK_COMMANDS } from '../../test/random-links.ts';

/** The seeds of the made-up files. */
const SEEDS = [1000, 1001, 1002];

const COMMANDS = [
  'item ingest',
  'project uncompile',
] as const satisfies (keyof typeof LINK_COMMANDS)[];

describe.each(COMMANDS)('%s: made-up files with links in more than one look', (command) => {
  it.each(
    LINK_EDITS.flatMap((kind) =>
      LINK_MODES.flatMap((mode) => SEEDS.map((seed) => ({ kind, mode, seed }))),
    ),
  )(
    'names nothing of an unchanged file, and takes or names an edit: $kind, links $mode, seed $seed',
    async ({ kind, mode, seed }) => {
      const { faults, back, named } = await randomLinks(seed, 1, kind, mode, command);
      expect(faults).toEqual([]);
      expect(back + named.length).toBe(1);
    },
  );
});
