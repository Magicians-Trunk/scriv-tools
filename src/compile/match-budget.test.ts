import { describe, expect, it } from 'vite-plus/test';
import { MatchBudget } from './match-budget.ts';
import { MatchSteps } from './match-steps.ts';

/** Searches a text with a pattern so many times. */
function searched(pattern: RegExp, text: string, times: number, budget = new MatchBudget()) {
  const steps = new MatchSteps(pattern);
  for (let time = 0; time < times; time += 1) {
    budget.search(steps, text);
  }
  return budget;
}

describe('MatchBudget', () => {
  it('stops one search that takes too many steps', () => {
    expect(() => searched(/(a+)+$/gv, `${'a'.repeat(40)}!`, 1)).toThrow(
      'a repeat that takes too many steps to match',
    );
  });

  it('stops searches that take too many steps together, by their counts', () => {
    // Each search takes about 200 million steps: every place goes on to the end of the text.
    const text = 'a'.repeat(20_000);
    expect(() => searched(/a[^b]*c/gv, text, 3)).not.toThrow();
    expect(() => searched(/a[^b]*c/gv, text, 60)).toThrow(
      'the replacements up to this one take too many steps together',
    );
  });

  it('counts no steps of a search whose bound is close to them', () => {
    // The text is long and the search is short, so only the bounds add up.
    const long = 'word '.repeat(200_000);
    expect(() => searched(/zebra/gv, long, 5000)).not.toThrow();
  });

  it('stops replacements that add too much text, and too many of them', () => {
    const budget = new MatchBudget();
    budget.replace(1, 4_000_000);
    expect(() => budget.replace(1, 20)).toThrow(
      'it makes the text longer than the 4,000,000 characters',
    );
    const matches = new MatchBudget();
    expect(() => {
      for (let match = 0; match < 10_000_000; match += 1) {
        matches.replace(1, 1);
      }
    }).toThrow('take too many steps together');
  });
});
