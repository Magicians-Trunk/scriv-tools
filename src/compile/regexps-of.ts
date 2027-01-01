/** The regular expressions of a project's pattern, which no text can hold up for ever. */
import type { IcuPattern } from './icu-pattern-types.ts';
import { dependsOnText, patternRegExp } from './icu-regexp.ts';
import { MatchBudget } from './match-budget.ts';
import { MatchSteps } from './match-steps.ts';

/**
 * Gives a pattern's regular expression for each text that it searches. It makes one for all of them
 * where the pattern allows it.
 *
 * @param pattern - The pattern, as `readIcuPattern` gives it.
 * @param budget - What the searches may take. By default, one for all of the texts.
 * @returns The regular expression for a text, as `patternRegExp` gives it. It throws too where the
 *   matches would take more than the budget, since nothing can stop a match that has started.
 */
export function regExpsOf(
  pattern: IcuPattern,
  budget = new MatchBudget(),
): (text: string) => RegExp {
  const made = (text: string) => {
    const regExp = patternRegExp(pattern, text);
    return { regExp, steps: new MatchSteps(regExp) };
  };
  let held: ReturnType<typeof made> | undefined;
  return (text) => {
    const { regExp, steps } = dependsOnText(pattern) ? made(text) : (held ??= made(text));
    budget.search(steps, text);
    return regExp;
  };
}
