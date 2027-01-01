/** What a read ICU pattern gives, for the regular expression that finds its matches. */
import type { Limit } from './icu-limits.ts';
import type { Source } from './icu-tokens.ts';

/** A pattern, as JavaScript reads it. */
export interface IcuPattern {
  /** The pattern, for the `v` flag. */
  source: Source;
  /** For each of ICU's group numbers, 0 the whole match, JavaScript's number for that group. */
  groups: number[];
  /** The name of each of ICU's groups, by its number, where it has one. */
  names: (string | undefined)[];
  /** The groups, by ICU's numbers, whose text JavaScript does not keep as ICU does. */
  lost: ReadonlySet<number>;
  /** What the pattern has that JavaScript cannot match as ICU does in some texts, and in which. */
  limits: Limit[];
  /** Whether it starts with a `^` with the flag `m`. ICU then looks for no match inside a CR LF. */
  startsLine: boolean;
  /** The flags the pattern needs: `v`, and `i` when it ignores case. */
  flags: string;
  /** Whether each match starts at `\G`, where the last one ended. */
  fromLastMatch: boolean;
}
