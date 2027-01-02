/** A search of one text for marks, which reads a stretch of it once, however many places ask for it. */

/** What a search found, and the place that it started from. */
interface Found {
  from: number;
  match: RegExpExecArray | null;
}

/** A text, and the last mark of each kind that a search of it found. */
export class TextSearch {
  readonly text: string;
  readonly #found = new Map<RegExp, Found>();

  /** @param text - The text to search. */
  constructor(text: string) {
    this.text = text;
  }

  /** The first match of a pattern from a place on. The pattern is global. */
  next(pattern: RegExp, from: number): RegExpExecArray | null {
    const last = this.#found.get(pattern);
    if (
      last !== undefined &&
      last.from <= from &&
      (last.match === null || from <= last.match.index)
    ) {
      return last.match;
    }
    pattern.lastIndex = from;
    const match = pattern.exec(this.text);
    this.#found.set(pattern, { from, match });
    return match;
  }

  /** Where what a pattern finds right at a place ends, if it is there. The pattern is sticky. */
  after(pattern: RegExp, at: number): number | undefined {
    pattern.lastIndex = at;
    return pattern.test(this.text) ? pattern.lastIndex : undefined;
  }
}
