/** The lines of an MDX text, and the fences around them. */
import type { TextSearch } from './text-search.ts';

/** What ends a line. */
const LINE_END = /\r\n|[\r\n]|$/g;

/** A line that opens a fence, or closes one, with the text after its marks. */
const FENCE_LINE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})(.*)$/;

/** A line of a text. */
export interface Line {
  from: number;
  to: number;
  /** The line has no text. The first line is never empty, since a block starts in it. */
  isEmpty: boolean;
  /** The line is in a fence, or opens or closes one. A fence that never closes is none. */
  isInFence: boolean;
}

/** The marks of a line that opens a fence, or closes one, and the text after them. */
function fenceMarks(text: string, { from, to }: Pick<Line, 'from' | 'to'>) {
  const [, marks, after = ''] = FENCE_LINE.exec(text.slice(from, to)) ?? [];
  return marks === undefined ? undefined : { marks, isBare: after.trim() === '' };
}

/** The lines of a text. It looks once for the end of a fence that never closes. */
export class FencedLines {
  readonly #search: TextSearch;
  /** The marks of the fences that never close. A later fence with the same marks never closes too. */
  readonly #unclosed: { marks: string; from: number }[] = [];
  /** The stretch that the last look for an empty line read. */
  #read = { from: 0, to: -1 };

  /** @param search - The text. */
  constructor(search: TextSearch) {
    this.#search = search;
  }

  /**
   * Each line from a place on.
   *
   * @yields Where each line starts and ends.
   */
  *#linesFrom(start: number): Generator<Pick<Line, 'from' | 'to'>> {
    let from = start;
    for (;;) {
      LINE_END.lastIndex = from;
      const { index: to, 0: lineEnd } = LINE_END.exec(this.#search.text)!;
      yield { from, to };
      if (lineEnd === '') {
        return;
      }
      from = to + lineEnd.length;
    }
  }

  /** Where the fence that a line opens with these marks ends, if it closes. */
  #fenceEnd(from: number, marks: string): number | undefined {
    if (this.#unclosed.some((open) => open.from <= from && marks.startsWith(open.marks))) {
      return undefined;
    }
    for (const line of this.#linesFrom(from)) {
      const closes = line.from > from ? fenceMarks(this.#search.text, line) : undefined;
      if (closes?.isBare && closes.marks.startsWith(marks)) {
        return line.to;
      }
    }
    this.#unclosed.push({ marks, from });
    return undefined;
  }

  /**
   * The lines of a block, from a place in its first line on.
   *
   * @yields Each line.
   */
  *from(start: number): Generator<Line> {
    const { text } = this.#search;
    let fenceTo = start;
    for (const line of this.#linesFrom(start)) {
      const isFirst = line.from === start;
      const marks = isFirst || line.from <= fenceTo ? undefined : fenceMarks(text, line)?.marks;
      if (marks !== undefined) {
        fenceTo = this.#fenceEnd(line.from, marks) ?? fenceTo;
      }
      yield {
        ...line,
        isEmpty: !isFirst && text.slice(line.from, line.to).trim() === '',
        isInFence: !isFirst && line.from <= fenceTo,
      };
    }
  }

  /**
   * The lines of a block that are in no fence.
   *
   * @yields Each line.
   */
  *inNoFence(start: number): Generator<Line> {
    for (const line of this.from(start)) {
      if (!line.isInFence) {
        yield line;
      }
    }
  }

  /** Where the last line before the first empty one that is in no fence ends. */
  beforeEmptyLine(start: number): number {
    if (this.#read.from <= start && start <= this.#read.to) {
      return this.#read.to;
    }
    let to = start;
    for (const line of this.from(start)) {
      if (line.isEmpty && !line.isInFence) {
        break;
      }
      ({ to } = line);
    }
    this.#read = { from: start, to };
    return to;
  }
}
