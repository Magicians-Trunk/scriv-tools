/**
 * Where a reader of an ICU pattern has got to. With the flag `x`, ICU passes over white space and
 * each comment from `#` to the end of its line, inside a set too (ICU User Guide, Regular
 * Expressions, Flag Options).
 */

/** The white space the flag `x` passes over. */
const SPACING = /\p{Pattern_White_Space}/u;
/** The characters that end a comment: line feed, carriage return, NEL and the line separator. */
const COMMENT_END = /[\n\r\u0085\u2028]/u;
const COMMENT = '#';

/** A part of the pattern ICU has and JavaScript cannot match as ICU does. */
export class UnreadablePattern extends Error {}

/**
 * The part of a pattern that stopped a read of it, or that JavaScript itself refused.
 *
 * @param failed - What the read threw.
 * @returns The part, in words.
 * @throws `failed` itself, where it is about no pattern.
 */
export function unreadPart(failed: unknown): string {
  if (failed instanceof UnreadablePattern || failed instanceof SyntaxError) {
    return failed.message;
  }
  throw failed;
}

export class PatternCursor {
  readonly pattern: string;
  /** Where the next character starts. */
  at = 0;
  /** Whether white space and comments are passed over, as the flag `x` asks. */
  freeSpacing = false;

  constructor(pattern: string) {
    this.pattern = pattern;
  }

  /** Whether the whole pattern is read. */
  get ended(): boolean {
    return this.at >= this.pattern.length;
  }

  /** The text from here on. */
  rest(): string {
    return this.pattern.slice(this.at);
  }

  /** The next character, read. */
  take(): string {
    const char = String.fromCodePoint(this.pattern.codePointAt(this.at)!);
    this.at += char.length;
    return char;
  }

  /** The next character, read, after any white space and comments `x` passes over. */
  takeSignificant(): string | undefined {
    this.skipSpacing();
    return this.ended ? undefined : this.take();
  }

  /** The next character, after any white space and comments `x` passes over, not read. */
  peek(): string | undefined {
    this.skipSpacing();
    return this.pattern[this.at];
  }

  /** Passes over white space and comments, where the flag `x` is on. */
  skipSpacing(): void {
    if (!this.freeSpacing) {
      return;
    }
    for (;;) {
      const char = this.pattern[this.at];
      if (char === COMMENT) {
        while (!this.ended && !COMMENT_END.test(this.pattern[this.at]!)) {
          this.at += 1;
        }
      } else if (char !== undefined && SPACING.test(char)) {
        this.at += 1;
      } else {
        return;
      }
    }
  }

  /** The bounds of `{n}`, `{n,}` or `{n,m}`, after the `{` and up to its `}`. */
  takeBounds(): string {
    let bounds = '';
    for (let char = this.takeSignificant(); char; char = this.takeSignificant()) {
      bounds += char;
      if (char === '}') {
        break;
      }
    }
    if (!/^\d+(?:,\d*)?\}$/.test(bounds)) {
      throw new UnreadablePattern('a { that is not quoted');
    }
    return bounds;
  }

  /** Moves past a comment `(?#…)`, from inside it. */
  passComment(): void {
    const end = this.pattern.indexOf(')', this.at);
    if (end < 0) {
      throw new UnreadablePattern('a comment that does not close');
    }
    this.at = end + 1;
  }
}
