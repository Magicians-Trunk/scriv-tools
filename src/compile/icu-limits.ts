/** What a pattern has that JavaScript cannot match as ICU does: in some texts, or beside a `\b`. */
import { LONG_FOLDING } from './full-case-folding.ts';
import { UnreadablePattern } from './icu-cursor.ts';

/** A part of a pattern, and the texts in which JavaScript cannot match it as ICU does. */
export interface Limit {
  text: RegExp;
  part: string;
}

/** Each part that JavaScript cannot match as ICU does in some texts. */
const LIMITS = {
  newLineBehind: {
    text: /\r\n/,
    part: 'a \\R or (?s). in a look-behind, in a text with a CR LF',
  },
  foldedReference: {
    text: LONG_FOLDING,
    part: 'a back reference that ignores case, in a text with a character such as ß',
  },
  /** The letters that JavaScript takes for combining marks where it ignores case, and `\X`'s `ⓜ`. */
  foldedMarks: {
    text: /[\u0345\u0399\u03B9\u1FBE\u24C2\u24DC]/,
    part: 'a back reference that ignores case, beside a \\b, \\B or \\X, in a text with a letter such as ι',
  },
} satisfies Record<string, Limit>;

/** The limits of one pattern, as its reader finds them. */
export class IcuLimits {
  readonly found: Limit[] = [];
  /** Whether the pattern has a `\b` or a `\B`. */
  private findsWords = false;
  /** What ICU finds other word boundaries after, at the end of a text, than where it has none. */
  private upsetsWords: string | undefined;

  add(limit: keyof typeof LIMITS): void {
    this.found.push(LIMITS[limit]);
  }

  /** Takes in a `\b` or a `\B`. */
  wordTest(): void {
    this.findsWords = true;
  }

  /** Takes in a part after which ICU finds other word boundaries at the end of a text. */
  upsets(part: string): void {
    this.upsetsWords ??= part;
  }

  /** Stops on a `\b` or a `\B` in a pattern with such a part. */
  check(): void {
    if (this.findsWords && this.upsetsWords !== undefined) {
      throw new UnreadablePattern(`a \\b or a \\B in a pattern with ${this.upsetsWords}`);
    }
  }
}
