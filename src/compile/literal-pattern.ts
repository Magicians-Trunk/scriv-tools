/** Plain text to find, as a pattern for JavaScript that matches it as ICU matches a literal string. */
import { fullyFolded } from './full-case-folding.ts';
import { literal } from './icu-escapes.ts';
import { flagsFor } from './icu-flags.ts';

/** Plain text, as a pattern for JavaScript. */
export interface LiteralPattern {
  /** The pattern, for the `v` flag. */
  source: string;
  /** The flags the pattern needs: `v`, and `i` when it ignores case. */
  flags: string;
}

/**
 * Plain text, as a pattern that matches it. Where it ignores case, it matches by full case
 * folding, as a literal string of an ICU pattern does.
 *
 * @param text - The text to find.
 * @param ignoresCase - Whether it ignores case.
 * @returns The pattern.
 */
export function literalPattern(text: string, ignoresCase: boolean): LiteralPattern {
  const chars = Array.from(text, (char) => char.codePointAt(0)!);
  const source = ignoresCase ? fullyFolded(chars) : chars.map(literal).join('');
  return { source, flags: flagsFor(ignoresCase) };
}
