/** Each fix that an uncompile offers can be picked, alone and with the others, or the stop names both. */
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { taken, TRASH } from '../../test/commented-project.ts';
import { inMemory } from '../../test/project-in-memory.ts';
import { bare } from '../../test/round-trip.ts';
import { link, PARA } from '../../test/rtf-builder.ts';
import type { FixChoice, OfferedChoice } from '../compile/fix-choice.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import type { FixPicks } from '../compile/fix-picks.ts';
import { checkPicks } from './picks-check.ts';

/** Gamma has a new heading, and one of its paragraphs came to Beta with another word. */
async function renamedAndMoved() {
  const items = [
    { id: 'B', title: 'Beta', text: 'Bee text' },
    { id: 'C', title: 'Gamma', text: `Cee text${PARA}${PARA}The red fox runs over the dog` },
  ];
  const made = await inMemory(
    items.map((each) => ({ ...each, custom: { targetfile: `${each.id}.md` } })),
    { filed: true, format: bare, topLevel: [TRASH] },
  );
  made.write(path.join(made.output, 'B.md'), '# Beta\n\nBee text\n\nThe red fox runs over the cat');
  made.write(path.join(made.output, 'C.md'), '# Omega\n\nCee text');
  return made;
}

/** Words with a comment on them. */
const on = (id: string, words: string) => link(`scrivcmt://${id}`, words);

/** The ID of the fix of a kind. */
const idOf = (open: readonly FixChoice[], kind: string) =>
  open.flatMap(({ fixes }) => fixes).find((fix) => fix.kind === kind)!.id;

/** A choice of one fix, whose ID is given. */
const choice = (id: string): OfferedChoice => ({
  choice: {
    id: `of-${id}`,
    file: '/docs/a.md',
    question: `What of ${id}?`,
    leave: 'Leave it.',
    fixes: [
      { id, kind: 'rename', words: `Fix ${id}.`, answer: { says: 'new-file', file: 'a.md' } },
    ],
  },
});

/** An uncompile that offers the fixes, but for `out` once each of `outBy` is picked. */
function offering(ids: readonly string[], out?: string, outBy: readonly string[] = []) {
  const run = (picks: FixPicks) => {
    const offered = ids.filter((id) => id !== out).map(choice);
    offered.forEach((each) => picks.given(each.choice));
    if (out !== undefined && !outBy.every((id) => picks.used().includes(id))) {
      offered.push(choice(out));
      picks.given(choice(out).choice);
    }
    return offered;
  };
  return {
    run,
    tries: vi.fn<(picks: FixPicks) => Promise<OfferedChoice[]>>(async (p) => run(p)),
  };
}

describe('the answer that a paragraph did not move, beside a heading that changed', () => {
  it('is taken alone, and the heading still waits', async () => {
    const made = await renamedAndMoved();
    const { open } = await taken(made);
    expect(open).toHaveLength(2);
    const next = await taken(made, idOf(open, 'two-changes'));
    expect(next.open.map(({ fixes }) => fixes.map(({ kind }) => kind))).toEqual([
      ['rename', 'replace'],
    ]);
    const { documents } = await made.model();
    expect((await documents.promises.text('B')).paragraphs).toHaveLength(3);
  });

  it.each(['rename', 'replace'])('is taken with the fix %s of the heading', async (kind) => {
    const made = await renamedAndMoved();
    const { open } = await taken(made);
    const { applied, open: left } = await taken(made, idOf(open, 'two-changes'), idOf(open, kind));
    expect(left).toEqual([]);
    expect(applied.isWhole).toBe(true);
  });
});

describe('the check of the picks', () => {
  it('names no single fix where two others each rule one out', async () => {
    const text = [
      'One here',
      `A ${on('C1', 'red')} dog`,
      `Old ${on('C2', 'fox')} den`,
      `Big ${on('C3', 'red fox')} ran`,
    ];
    const comment = ['C1', 'C2', 'C3'].map((id) => ({ id, text: `Note ${id}` }));
    const items = [
      { id: 'A', title: 'Alpha', text: text.join(PARA + PARA), comment },
      { id: 'B', title: 'Beta', text: 'Bee text' },
    ];
    const made = await inMemory(
      items.map((each) => ({ ...each, custom: { targetfile: `${each.id}.md` } })),
      { filed: true, format: bare, topLevel: [TRASH] },
    );
    made.write(path.join(made.output, 'A.md'), '# Alpha\n\nOne here');
    made.write(
      path.join(made.output, 'B.md'),
      '# Beta\n\nBee text\n\nThe red fox sat\n\nMy red fox lay',
    );
    const { open } = await taken(made);
    const [red, fox, both] = open.map(({ fixes }) => fixes[0]!.id);
    await expect(taken(made, red!, fox!, both!)).rejects.toThrow(
      `The other picked fixes rule out the fix ${both}. Leave out one of them. The change: ${open[2]!.question} The fix: ${open[2]!.fixes[0]!.words}`,
    );
  });

  it('names the fix that rules out one which only a third fix brings', async () => {
    const text = ['Here now', `${on('C1', 'big red')} lake`, `${on('C2', 'then red')} hen quick`];
    const comment = ['C1', 'C2'].map((id) => ({ id, text: `Note ${id}` }));
    const items = [
      { id: 'A', title: 'Alpha', text: 'Dog fox green' },
      { id: 'B', title: 'Beta', text: 'Bee text' },
      { id: 'C', title: 'Gamma', text: text.join(PARA + PARA), comment },
    ];
    const made = await inMemory(
      items.map((each) => ({ ...each, custom: { targetfile: `${each.id}.md` } })),
      { filed: true, format: bare, topLevel: [TRASH] },
    );
    const files = {
      'A.md': '# Delta\n\nDog old fox green\n\nlazy red song',
      'B.md': '# Beta\n\nBee text\n\nthen then red door',
      'C.md': '# Gamma\n\nHere now',
    };
    for (const [name, held] of Object.entries(files)) {
      made.write(path.join(made.output, name), held);
    }
    const { open } = await taken(made);
    const replaced = idOf(open, 'replace');
    const next = (await taken(made, replaced)).open;
    const [later, other] = next.map(
      ({ fixes }) => fixes.find(({ words }) => words.includes('in "Beta"'))!.id,
    );
    expect(open.flatMap(({ fixes }) => fixes.map(({ id }) => id))).not.toContain(later);
    await expect(taken(made, replaced, later!, other!)).rejects.toThrow(/exclude each other/);
  });

  const MANY = Array.from({ length: 32 }, (_, at) => `fix-${at}`);

  it.each([
    { most: 0, runs: 1 },
    { most: 2, runs: 3 },
  ])('asks $runs times of all the IDs that no choice has', async ({ most, runs }) => {
    const picks = pickedFixes(new Set([...MANY, 'old', 'stale']));
    const { run, tries } = offering(MANY);
    await expect(checkPicks(picks, run(picks), tries, most)).rejects.toThrow(
      'No change of the files has the fix old or stale.',
    );
    expect(tries).toHaveBeenCalledTimes(runs);
  });

  it.each([0, 17, 31])('finds the one that rules a fix out in few trials, at %i', async (at) => {
    const picks = pickedFixes(new Set([...MANY, 'last']));
    const { run, tries } = offering(MANY, 'last', [MANY[at]!]);
    await expect(checkPicks(picks, run(picks), tries)).rejects.toMatchObject({
      problem: { id: 'last', by: { id: MANY[at] }, isByOne: true },
    });
    // One with no pick, one for each half, and one without the fix that it found.
    expect(tries).toHaveBeenCalledTimes(1 + Math.log2(MANY.length) + 1);
  });
});
