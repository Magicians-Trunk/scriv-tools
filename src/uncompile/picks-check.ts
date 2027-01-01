/**
 * The check that each picked fix was made. A fix that another one rules out names both, which some
 * trials with fewer fixes show.
 */
import type { FixChoice, OfferedChoice } from '../compile/fix-choice.ts';
import { FixPickError } from '../compile/fix-picks.ts';
import type { FixPicks } from '../compile/fix-picks.ts';

/** Gives each choice that an uncompile with some picks comes to. */
type TriesPicks = (picks: FixPicks) => Promise<readonly OfferedChoice[]>;

/** The choice that has a fix, if one has it. */
const offeredWith = (offered: readonly OfferedChoice[], id: string) =>
  offered.find(({ choice }) => choice.fixes.some((fix) => fix.id === id));

/** A fix, with what it does and its change, in words. */
function saidOf({ question, fixes }: FixChoice, id: string) {
  return { id, words: fixes.find((fix) => fix.id === id)!.words, question };
}

/** Whether a fix only says that two paragraphs are two changes, so that it has nothing left to do. */
const isMade = ({ fixes }: FixChoice, id: string) =>
  fixes.some((fix) => fix.id === id && fix.kind === 'two-changes');

/**
 * The fix that rules another one out: the last of the fewest first ones that do. Each trial is a whole
 * uncompile, so it halves the fixes that are left.
 */
async function rulingOut(
  id: string,
  used: readonly string[],
  isOutBy: (others: readonly string[]) => Promise<boolean>,
) {
  let [without, by] = [0, used.length];
  while (by - without > 1) {
    const middle = Math.floor((without + by) / 2);
    if (await isOutBy(used.slice(0, middle))) {
      by = middle;
    } else {
      without = middle;
    }
  }
  const other = used[by - 1]!;
  const isByOne = used.length === 1 || !(await isOutBy(used.filter((each) => each !== other)));
  return { id: other, isByOne };
}

/**
 * Stops where a picked fix was not made: no choice has it, or another picked fix rules it out. A pick
 * that says that a paragraph did not move is made where another pick took the change in already.
 *
 * @param picks - The picks, after the uncompile took them.
 * @param offered - Each choice that the uncompile came to.
 * @param tries - Gives the choices of the uncompile with other picks.
 * @param most - How many picks to leave out in turn, from the last one, to find a fix that only a third
 *   one brings. By default, all of them.
 * @returns The choice of each fix that is made with nothing left to do.
 * @throws {@link FixPickError} Which names each fix that no choice has, or else one that is ruled out.
 */
export async function checkPicks(
  picks: FixPicks,
  offered: readonly OfferedChoice[],
  tries: TriesPicks,
  most = Infinity,
): Promise<OfferedChoice[]> {
  const unused = picks.unused();
  if (unused.length === 0) {
    return [];
  }
  // A fix can be picked alone just where the uncompile offers it with no pick.
  const known = [...offered, ...(await tries(picks.only(() => false)))];
  const used = picks.used();
  const byOne = new Map<string, string>();
  let unknown = unused.filter((id) => offeredWith(known, id) === undefined);
  // Any other fix can still be one that only a third fix brings.
  for (const other of used.toReversed().slice(0, most)) {
    if (unknown.length === 0) {
      break;
    }
    const some = picks.only((each) => each !== other);
    known.push(...(await tries(some)));
    const left = new Set(some.unused());
    unknown.filter((id) => !left.has(id)).forEach((id) => byOne.set(id, other));
    unknown = unknown.filter((id) => left.has(id));
  }
  if (unknown.length > 0) {
    throw new FixPickError({ kind: 'unknown', ids: unknown });
  }
  const made: OfferedChoice[] = [];
  for (const id of unused) {
    const own = offeredWith(known, id)!;
    if (isMade(own.choice, id)) {
      made.push(own);
      continue;
    }
    const only = byOne.get(id);
    const by =
      only === undefined
        ? await rulingOut(id, used, async (others) => {
            const some = picks.only((each) => each === id || others.includes(each));
            await tries(some);
            return some.unused().includes(id);
          })
        : { id: only, isByOne: true };
    throw new FixPickError({
      kind: 'ruled-out',
      ...saidOf(own.choice, id),
      by: saidOf(offeredWith(known, by.id)!.choice, by.id),
      isByOne: by.isByOne,
    });
  }
  return made;
}
