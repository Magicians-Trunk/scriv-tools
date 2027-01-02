/** The lines of a block in an MDX text, in the quotes and the fences around them. */

/** What ends a line. */
export const LINE_END = /\r\n|[\r\n]|$/g;

/** The mark of a quote at the start of a line in it. */
const QUOTE_MARK = /[ \t]*> ?/y;

/** A line that opens a fence, or closes one, with the text after its marks. */
const FENCE_LINE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})(.*)$/;

/** A line of a block, with no marks of the quotes around it. */
export interface Line {
  from: number;
  to: number;
  /** The line has no text. The first line is never empty, since the block starts in it. */
  isEmpty: boolean;
  /** The line is in a fence, or opens or closes one. A fence that never closes is none. */
  isInFence: boolean;
}

/** The marks of the quotes and the lists that a line starts in. */
const CONTAINERS = /^(?:[ \t]*(?:>|(?:[-+*]|\d+[.)])(?=[ \t])))*/;

/** How many quotes stand around a place. */
function quotesAround(text: string, start: number): number {
  const before = text.slice(0, start);
  const line = before.slice(Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1);
  return CONTAINERS.exec(line)![0].split('>').length - 1;
}

/**
 * The text of each line from a place on, up to the end of the quotes around it.
 *
 * @yields Where each line starts after its quote marks, and where it ends.
 */
function* linesInQuotes(
  text: string,
  start: number,
  quotes: number,
): Generator<Pick<Line, 'from' | 'to'>> {
  let from = start;
  for (;;) {
    LINE_END.lastIndex = from;
    const { index: to, 0: lineEnd } = LINE_END.exec(text)!;
    yield { from, to };
    if (lineEnd === '') {
      return;
    }
    from = to + lineEnd.length;
    for (let mark = 0; mark < quotes; mark += 1) {
      QUOTE_MARK.lastIndex = from;
      if (!QUOTE_MARK.test(text)) {
        return;
      }
      from = QUOTE_MARK.lastIndex;
    }
  }
}

/**
 * A text up to the end of the quotes around a place, with a space for each character of their marks. So
 * each place in it is the same as in the text, and no mark of a quote is the end of a tag.
 */
export function withoutQuotes(text: string, start: number): string {
  const quotes = quotesAround(text, start);
  if (quotes === 0) {
    return text;
  }
  let plain = text.slice(0, start);
  for (const { from, to } of linesInQuotes(text, start, quotes)) {
    const between = text.slice(plain.length, from);
    plain += between.replaceAll(/[^\r\n]/g, ' ') + text.slice(from, to);
  }
  return plain;
}

/** The marks of a line that opens a fence, or closes one, and the text after them. */
function fenceMarks(text: string, { from, to }: Pick<Line, 'from' | 'to'>) {
  const [, marks, after = ''] = FENCE_LINE.exec(text.slice(from, to)) ?? [];
  return marks === undefined ? undefined : { marks, isBare: after.trim() === '' };
}

/** Where the fence that a line opens with these marks ends, if it closes. */
function fenceEnd(text: string, from: number, marks: string): number | undefined {
  for (const line of linesInQuotes(text, from, 0)) {
    const closes = line.from > from ? fenceMarks(text, line) : undefined;
    if (closes?.isBare && closes.marks.startsWith(marks)) {
      return line.to;
    }
  }
  return undefined;
}

/**
 * The lines of a block, from a place in its first line on.
 *
 * @yields Each line.
 */
export function* linesFrom(text: string, start: number): Generator<Line> {
  let fenceTo = start;
  /** The marks of the fences that never close. A later fence with the same marks never closes too. */
  const unclosed: string[] = [];
  for (const line of linesInQuotes(text, start, 0)) {
    const isFirst = line.from === start;
    const marks = isFirst || line.from <= fenceTo ? undefined : fenceMarks(text, line)?.marks;
    if (marks !== undefined && !unclosed.some((open) => marks.startsWith(open))) {
      const end = fenceEnd(text, line.from, marks);
      if (end === undefined) {
        unclosed.push(marks);
      } else {
        fenceTo = end;
      }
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
export function* linesInNoFence(text: string, start: number): Generator<Line> {
  for (const line of linesFrom(text, start)) {
    if (!line.isInFence) {
      yield line;
    }
  }
}

/** Where the last line before the first empty one that is in no fence ends. */
export function beforeEmptyLine(text: string, start: number): number {
  let end = start;
  for (const line of linesFrom(text, start)) {
    if (line.isEmpty && !line.isInFence) {
      break;
    }
    end = line.to;
  }
  return end;
}
