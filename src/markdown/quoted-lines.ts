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

/** How many quotes stand around a place where a block starts. */
export function quotesAround(text: string, start: number): number {
  const before = text.slice(0, start);
  const line = before.slice(Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1);
  return line.split('>').length - 1;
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

/** Where the quotes around a place end. With no quotes, that is the end of the text. */
export function endOfQuotes(text: string, start: number, quotes: number): number {
  let end = text.length;
  if (quotes > 0) {
    for (const { to } of linesInQuotes(text, start, quotes)) {
      end = to;
    }
  }
  return end;
}

/** The marks of a line that opens a fence, or closes one, and the text after them. */
function fenceMarks(text: string, { from, to }: Pick<Line, 'from' | 'to'>) {
  const [, marks, after = ''] = FENCE_LINE.exec(text.slice(from, to)) ?? [];
  return marks === undefined ? undefined : { marks, isBare: after.trim() === '' };
}

/** Where the fence that a line opens with these marks ends, if it closes in the same quotes. */
function fenceEnd(text: string, from: number, quotes: number, marks: string): number | undefined {
  for (const line of linesInQuotes(text, from, quotes)) {
    const closes = line.from > from ? fenceMarks(text, line) : undefined;
    if (closes?.isBare && closes.marks.startsWith(marks)) {
      return line.to;
    }
  }
  return undefined;
}

/**
 * The lines of a block, from a place in its first line up to the end of the quotes around it.
 *
 * @yields Each line.
 */
export function* linesFrom(text: string, start: number, quotes: number): Generator<Line> {
  let fenceTo = start;
  /** The marks of the fences that never close. A later fence with the same marks never closes too. */
  const unclosed: string[] = [];
  for (const line of linesInQuotes(text, start, quotes)) {
    const isFirst = line.from === start;
    const marks = isFirst || line.from <= fenceTo ? undefined : fenceMarks(text, line)?.marks;
    if (marks !== undefined && !unclosed.some((open) => marks.startsWith(open))) {
      const end = fenceEnd(text, line.from, quotes, marks);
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
export function* linesInNoFence(text: string, start: number, quotes: number): Generator<Line> {
  for (const line of linesFrom(text, start, quotes)) {
    if (!line.isInFence) {
      yield line;
    }
  }
}

/** Where the last line before an empty one ends, and whether a fence before it holds an empty line. */
export function beforeEmptyLine(text: string, start: number, quotes: number) {
  let end = start;
  let isPastEmpty = false;
  for (const line of linesFrom(text, start, quotes)) {
    if (line.isEmpty && !line.isInFence) {
      break;
    }
    isPastEmpty ||= line.isEmpty;
    end = line.to;
  }
  return { end, isPastEmpty };
}
