/** The stretches of an MDX text that stand in the same quotes, each without the marks of its quotes. */

/** What ends a line. */
const LINE_END = /\r\n|[\r\n]|$/g;

/** The marks of the quotes and the lists that a line starts in. */
const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-+*]|\d+[.)])(?=[ \t])))*/;

/** The mark of a quote at the start of a line in it. */
const QUOTE_MARK = /[ \t]*> ?/y;

/** A stretch of a text. */
export interface Stretch<T> {
  /** Where it starts in the whole text. */
  from: number;
  /** What reads it. */
  reader: T;
}

/** A line of the whole text. */
interface TextLine {
  from: number;
  /** Where the next line starts. */
  next: number;
  /** How many quotes its text stands in. */
  quotes: number;
}

/**
 * Where the text of a line starts after the marks of its quotes, or none where it starts with fewer
 * marks. A line of a list in a quote has only the marks before the list.
 */
function afterQuotes(text: string, from: number, quotes: number): number | undefined {
  let at = from;
  for (let mark = 0; mark < quotes; mark += 1) {
    QUOTE_MARK.lastIndex = at;
    if (!QUOTE_MARK.test(text)) {
      return undefined;
    }
    at = QUOTE_MARK.lastIndex;
  }
  return at;
}

/** The lines of a text. */
function linesOf(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let from = 0;
  for (const { index, 0: lineEnd } of text.matchAll(LINE_END)) {
    const marks = CONTAINERS.exec(text.slice(from, index))![0];
    const next = index + lineEnd.length;
    lines.push({ from, next, quotes: marks.split('>').length - 1 });
    from = next;
  }
  return lines;
}

/**
 * A text that is read by the quotes that its places stand in. A stretch goes on as long as each line
 * starts with the marks of its quotes. It has a space for each character of those marks, so that a place
 * in it is as far from its start as in the whole text, and no mark of a quote is the end of a tag.
 */
export class QuotedText<T> {
  readonly #text: string;
  readonly #read: (text: string) => T;
  readonly #lines: TextLine[];
  /** The stretch of each line, by how many quotes it is for. */
  readonly #stretches = new Map<number, Map<number, Stretch<T>>>();

  /**
   * @param text - The whole text.
   * @param read - What makes the reader of a stretch from its text.
   */
  constructor(text: string, read: (text: string) => T) {
    this.#text = text;
    this.#read = read;
    this.#lines = linesOf(text);
  }

  /** The number of the line that a place is on, from 0. */
  #lineAt(place: number): number {
    let [low, high] = [0, this.#lines.length - 1];
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.#lines[middle]!.from <= place) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    return low;
  }

  /** Whether a line goes on in the quotes of the line before it. */
  #goesOn(line: number, quotes: number): boolean {
    const before = this.#lines[line - 1];
    const own = this.#lines[line];
    return (
      before !== undefined &&
      own !== undefined &&
      before.quotes >= quotes &&
      afterQuotes(this.#text, own.from, quotes) !== undefined
    );
  }

  /** The stretch that the text at a place stands in. */
  at(place: number): Stretch<T> {
    const line = this.#lineAt(place);
    const { quotes } = this.#lines[line]!;
    const stretches = this.#stretches.get(quotes) ?? new Map<number, Stretch<T>>();
    this.#stretches.set(quotes, stretches);
    return stretches.get(line) ?? this.#stretchAt(line, quotes, stretches);
  }

  /** The stretch around a line that is in none yet. */
  #stretchAt(line: number, quotes: number, stretches: Map<number, Stretch<T>>): Stretch<T> {
    let first = line;
    while (this.#goesOn(first, quotes)) {
      first -= 1;
    }
    const { from, next } = this.#lines[first]!;
    const parts = [this.#text.slice(from, next)];
    let last = first;
    while (this.#goesOn(last + 1, quotes)) {
      last += 1;
      const own = this.#lines[last]!;
      const start = afterQuotes(this.#text, own.from, quotes)!;
      parts.push(' '.repeat(start - own.from), this.#text.slice(start, own.next));
    }
    const stretch = { from, reader: this.#read(parts.join('')) };
    for (let each = first; each <= last; each += 1) {
      stretches.set(each, stretch);
    }
    return stretch;
  }
}
