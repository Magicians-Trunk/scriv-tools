/**
 * What the replacements of one compile may take together. Each text and each row can be harmless alone,
 * and a project can hold any number of both, so one budget holds the steps of every search and all of
 * the text that the rows add.
 */
import { UnreadablePattern } from './icu-cursor.ts';
import { Runs } from './match-bound.ts';
import type { MatchSteps } from './match-steps.ts';

/**
 * The most steps of the searches of one compile, by their bounds, and again by their counts. A search
 * takes some seconds for each. The bounds cost nearly nothing, so the count of the steps starts once
 * they are used up.
 */
const MOST_STEPS = 4_000_000_000;

/** The most steps for each character of a text that need no count, since the bound is close to them. */
const CLOSE_BOUND = 64;

/** How long one match takes to replace, in steps of a search. */
const MATCH_COST = 500;

/** The most UTF-16 units that the replacements of one compile add to its text. */
const MOST_ADDED = 4_000_000;

/** A stop on a replacement that takes too much, with the change that gets past it. */
export class OverBudget extends Error {
  readonly correction: string;

  /**
   * @param message - What the replacement does.
   * @param correction - The change that gets past the stop.
   */
  constructor(message: string, correction: string) {
    super(message);
    this.correction = correction;
  }
}

/** The steps and the text that the replacements of one compile have left. */
export class MatchBudget {
  /** The steps by the bounds of the searches that no count ran for. */
  private bounded = 0;
  /** The steps by count, with what the counts and the replaced matches cost. */
  private counted = 0;
  private added = 0;
  /** What the last text searched has, by the flags of the patterns, for the next row to find. */
  private readonly runs = new Map<string, Runs>();

  /**
   * Takes the steps of the search for every match in a text.
   *
   * @param steps - The steps of the pattern.
   * @param text - The text.
   * @throws UnreadablePattern Where the one search takes too many steps.
   * @throws {@link OverBudget} Where it does with those before it.
   */
  search(steps: MatchSteps, text: string): void {
    const most = steps.atMost(this.runsOf(text, steps.flags));
    if (this.bounded + most <= MOST_STEPS) {
      this.bounded += most;
      return;
    }
    if (most <= CLOSE_BOUND * (text.length + 1)) {
      this.take(most);
      return;
    }
    const { steps: counted, cost } = steps.count(text, MOST_STEPS);
    if (counted === undefined) {
      throw new UnreadablePattern('a repeat that takes too many steps to match');
    }
    this.take(counted + cost);
  }

  /**
   * Takes the replacement of one match.
   *
   * @param was - The length of the match.
   * @param now - The length of what takes its place.
   * @throws {@link OverBudget} Where the replacements add too much text, or take too long.
   */
  replace(was: number, now: number): void {
    this.added += Math.max(0, now - was);
    if (this.added > MOST_ADDED) {
      throw new OverBudget(
        `it makes the text longer than the ${MOST_ADDED.toLocaleString('en')} characters that all replacements of a compile can add`,
        'Change the replacements, so that none finds what another one writes',
      );
    }
    this.take(MATCH_COST);
  }

  private runsOf(text: string, flags: string): Runs {
    const held = this.runs.get(flags);
    const runs = held?.text === text ? held : new Runs(text, flags);
    this.runs.set(flags, runs);
    return runs;
  }

  private take(steps: number): void {
    this.counted += steps;
    if (this.counted > MOST_STEPS) {
      throw new OverBudget(
        'the replacements up to this one take too many steps together',
        'Turn off some replacements, or give them more exact text to find',
      );
    }
  }
}
