/** The choices of a setting for one change to a compiled file, tried only once a person asks for them. */
import type { FixChoice, OfferedChoice } from '../compile/fix-choice.ts';
import { inRun } from '../markdown/run-reads.ts';
import { namedChanges } from './changed-files.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { offeredBy, settingChoices } from './setting-choices.ts';
import { unpickedSet, waitingChanges } from './uncompile-changes.ts';
import type { SettledChanges } from './uncompile-changes.ts';

/**
 * The choices of the settings that keep one change out of the project. Each fix is tried first, which
 * compiles the project again, so `folderDrift` tries none. `uncompileChanges` gives the same choices, with
 * those of every other change.
 *
 * @param read - What `readUncompile` read.
 * @param key - The key of the change, as `folderDrift` gives it.
 * @returns The choices, or none where no setting brings the change in, or where the change is gone.
 * @example
 * ```ts
 * const choices = await settingChoicesOf(await readUncompile(given), change.key);
 * ```
 */
export async function settingChoicesOf(read: UncompileRead, key: string): Promise<FixChoice[]> {
  return await inRun(async () => {
    const found = { ...(await waitingChanges(read)), again: unpickedSet };
    return (await settingsAsked(found, [key])).map(({ choice }) => choice);
  });
}

/** The choices of the settings that keep some changes out, by their keys, among those that a look found. */
export async function settingsAsked(
  found: Pick<SettledChanges, 'from' | 'set' | 'fixes' | 'report' | 'again'>,
  keys: readonly string[],
): Promise<OfferedChoice[]> {
  const { from, set, again } = found;
  const asked = namedChanges(found).filter(({ key }) => keys.includes(key));
  if (asked.length === 0) {
    return [];
  }
  const blocks = new Set(asked.flatMap((each) => each.blocks));
  return offeredBy(await settingChoices(from, set, again, blocks), set);
}
