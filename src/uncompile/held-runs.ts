/** The runs of the uncompile that a look or a check of picks makes, each made once for one input. */
import type { ChangeSet } from '../compile/change-set.ts';
import type { Settled } from '../compile/settled-fixes.ts';
import type { UncompileInput } from '../compile/uncompile-input.ts';
import type { SettledCopies } from './settled-copies.ts';

/** What one run takes beside the project and its files. */
export interface RunAsked {
  /** What the picked fixes say. */
  settled: Settled & Pick<UncompileInput, 'leftFiles'>;
  /** What the picks say of the files that moved. */
  copies: Pick<SettledCopies, 'moved' | 'unsure' | 'fresh'>;
  /** How a person takes out a link that stays. */
  howToTakeOut: string | undefined;
}

/** The sets and maps of an input as lists, which JSON writes. */
const asLists = (_key: string, value: unknown) =>
  value instanceof Set || value instanceof Map ? [...value] : value;

/**
 * The change set of each run, for as long as its owner lasts. The trials of a check of picks come to the
 * same picks many times, and each run compares every changed file.
 */
export class HeldRuns {
  readonly #sets = new Map<UncompileInput, Map<string, ChangeSet>>();

  /** The change set of an input with what a run asks: from the run before that asked the same, or from `run`. */
  async of(
    input: UncompileInput,
    asked: RunAsked,
    run: () => Promise<ChangeSet>,
  ): Promise<ChangeSet> {
    const sets = this.#sets.get(input) ?? new Map<string, ChangeSet>();
    this.#sets.set(input, sets);
    const key = JSON.stringify(asked, asLists);
    const set = sets.get(key) ?? (await run());
    sets.set(key, set);
    return set;
  }
}
