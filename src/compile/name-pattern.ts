/**
 * The name patterns of a project, such as `*.md`, matched to the paths of files. A pattern can have so
 * many ways to match one long name that the match never ends, and nothing can stop a match that has
 * started. So each search is counted first, as that of a replacement's regular expression is.
 */
import picomatch from 'picomatch';
import { MatchBudget } from './match-budget.ts';
import { MatchSteps } from './match-steps.ts';

/** The most characters that a name pattern holds. */
export const LONGEST_NAME_PATTERN = 4096;

/** How much of a pattern an error shows. */
const SHOWN = 80;

/** A name pattern that no file is matched to: it is too long, or it has too many ways to match. */
export class NamePatternError extends Error {
  /** The pattern. */
  readonly pattern: string;

  constructor(pattern: string, why: string) {
    const shown = pattern.length > SHOWN ? `${pattern.slice(0, SHOWN)}...` : pattern;
    super(`The name pattern "${shown}" ${why}`);
    this.name = 'NamePatternError';
    this.pattern = pattern;
  }
}

/** An escape or a set of a regular expression with no flag, where a set ends at its first `]`. */
const ESCAPE_OR_SET = /\\[^]|\[(?:\\[^]|[^\]\\])*\]/g;

/** An escape, or a `[` alone. */
const ESCAPE_OR_OPEN = /\\[^]|\[/g;

/** The same regular expression with each `[` in a set escaped, since the count reads sets in sets. */
const withPlainSets = (source: string) =>
  source.replaceAll(ESCAPE_OR_SET, (part) =>
    part.startsWith('[')
      ? `[${part.slice(1).replaceAll(ESCAPE_OR_OPEN, (each) => (each === '[' ? String.raw`\[` : each))}`
      : part,
  );

/**
 * A pattern with nothing that it reads as more than itself: letters, digits and plain marks, and any
 * other character only after a `\\`. One that starts with `./` or ends with `/` matches more.
 */
const EXACT_PATH = /^(?!\.\/)(?:[\p{L}\p{N}/._ -]|\\[^\p{L}\p{N}/._ -])+(?<!\/)$/u;

/** A character after a `\\`, which stands for itself. */
const ESCAPED = /\\([^])/g;

/** Matches the paths of files to one pattern, within what one budget of steps allows. */
function matcherOf(pattern: string, options: picomatch.PicomatchOptions) {
  if (pattern.length > LONGEST_NAME_PATTERN) {
    throw new NamePatternError(
      pattern,
      `is longer than ${LONGEST_NAME_PATTERN} characters. Write a shorter one.`,
    );
  }
  if (EXACT_PATH.test(pattern)) {
    const path = pattern.replaceAll(ESCAPED, '$1');
    return (file: string): boolean => file === path;
  }
  const matches = picomatch(pattern, options);
  const { source, flags } = picomatch.makeRe(pattern, options);
  const steps = new MatchSteps(new RegExp(withPlainSets(source), `${flags}g`));
  const budget = new MatchBudget();
  return (file: string): boolean => {
    try {
      budget.search(steps, file);
    } catch {
      throw new NamePatternError(
        pattern,
        `takes too many steps to match ${file}. Write one with fewer *, and with more exact text between them.`,
      );
    }
    return matches(file);
  };
}

/**
 * Gives a test of whether the path of a file matches one of some name patterns.
 *
 * @param patterns - The patterns, each with `*`, `**`, `?`, `[...]`, `{...}` and `!`.
 * @param options - How they match. With `dot`, a `*` takes a file whose name starts with a dot too.
 * @returns The test. It throws a {@link NamePatternError} where a match would take too long.
 * @throws {@link NamePatternError} When a pattern is too long.
 * @example
 * ```ts
 * const isPage = nameMatcher(['docs/*.md']);
 * isPage('docs/one.md'); // true
 * ```
 */
export function nameMatcher(
  patterns: readonly string[],
  options: { dot?: boolean } = {},
): (file: string) => boolean {
  const matchers = patterns.map((pattern) => matcherOf(pattern, options));
  return (file) => matchers.some((matches) => matches(file));
}
