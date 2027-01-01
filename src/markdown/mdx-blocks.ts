/**
 * The blocks of code in an MDX file: its `import` and `export` lines, the braces that stand on lines of
 * their own, such as a comment in MDX, and an element with a fence in its lines. Markdown alone reads
 * such code as text, and joins its lines. So the read of an MDX file takes each block as HTML, whose
 * lines stay as the file has them. MDX itself has no comment in HTML, and stops on one. The files that
 * people have hold them, so the read takes each as one block too.
 */
import type { gfmTable } from 'micromark-extension-gfm-table';

type Extension = ReturnType<typeof gfmTable>;
type Constructs = NonNullable<Extension['flow']>[string];
type Construct = Exclude<NonNullable<Constructs>, unknown[]>;
type State = ReturnType<Construct['tokenize']>;
type Code = Parameters<State>[0];

/** The parser's code of a tab. Each code below it ends a line. */
const TAB = -2;

/** The start of a line that MDX reads as code of a module. */
const MODULE_CODE = /(?:import|export) /y;

/** A line with nothing on it, or the end of the text. */
const EMPTY_LINE = /\r?\n[ \t]*(?:\r?\n|$)|$/g;

/** What is left of a line that holds nothing more. */
const REST_OF_LINE = /[ \t]*(?:\r?\n|$)/y;

/** A line that starts an element and holds nothing but tags. */
const TAG_LINE = /^<(?:[^>]*|.*>)[ \t]*$/;

/** The start of a comment in HTML, or of a tag with a name that Markdown reads past an empty line. */
const PAST_EMPTY_LINES = /<(?:!--|(pre|script|style|textarea)(?=[\s>]|$))/iy;

/** The name of a component, which starts with a capital letter in MDX. */
const COMPONENT_NAME = /^[A-Z]/;

/** What tells where a tag ends: a string, the start of braces, or the end. Another `<` is in no tag. */
const IN_TAG = /"[^"]*"|'[^']*'|[{<]|\/?>/g;

/** What ends a comment in HTML. */
const COMMENT_END = /-->/;

/** What starts braces. */
const BRACES_START = /\{/;

/** What ends a line. */
const LINE_END = /\r\n|[\r\n]|$/g;

/** The mark of a quote at the start of a line in it. */
const QUOTE_MARK = /[ \t]*> ?/y;

/** A line that opens a fence, or closes one, with the text after its marks. */
const FENCE_LINE = /^[ \t]*(`{3,}(?=[^`]*$)|~{3,})(.*)$/;

/** The parser's codes of the characters that a block of code starts with. */
const STARTS = Array.from('ie{<', (character) => character.codePointAt(0)!);

/**
 * What tells how deep code is: a comment, a string, a regular expression, the start of a template
 * string, or a bracket. An address in the text of an element, such as `https://a.b`, starts no comment.
 */
const TOKEN = new RegExp(
  [
    String.raw`/\*[^]*?\*/`,
    String.raw`(?<!:)//.*`,
    String.raw`'(?:\\.|[^'\\\n])*'`,
    String.raw`"(?:\\.|[^"\\\n])*"`,
    String.raw`(?<=(?:[(,=:[!&|?{;]|=>|\breturn)\s*)/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+/`,
    '[`{}()[\\]]',
  ].join('|'),
  'g',
);

/** What ends the text of a template string, or puts code in it. */
const IN_TEMPLATE = /\\[^]|`|\$\{/g;

/** The mark that starts and ends a template string. */
const TEMPLATE = '`';

/** The brackets that open. */
const OPENS = '{[(';

/** The brackets that close. */
const CLOSES = '}])';

/** A place in code, and how many brackets, comments and template strings are open from there on. */
interface Depth {
  at: number;
  open: number;
}

/**
 * How deep code is, from a place on.
 *
 * @yields Each place where the depth changes.
 */
function* depthsIn(text: string, start: number): Generator<Depth> {
  /** What is open, the last one last. */
  const open: string[] = [];
  let at = start;
  for (;;) {
    const pattern = open.at(-1) === TEMPLATE ? IN_TEMPLATE : TOKEN;
    pattern.lastIndex = at;
    const found = pattern.exec(text);
    if (found === null) {
      return;
    }
    const [token] = found;
    at = found.index + token.length;
    const last = token.at(-1)!;
    if (token.startsWith('/*')) {
      yield { at: found.index, open: open.length + 1 };
    } else if (token === TEMPLATE && open.at(-1) === TEMPLATE) {
      open.pop();
    } else if (
      token === TEMPLATE ||
      token === '${' ||
      (token.length === 1 && OPENS.includes(last))
    ) {
      open.push(last);
    } else if (token.length === 1 && CLOSES.includes(last)) {
      open.pop();
    } else {
      continue;
    }
    yield { at, open: open.length };
  }
}

/**
 * Where the code of a module ends: at the first empty line where nothing is open. Where what is open
 * never closes, it ends at the first empty line.
 */
function moduleEnd(text: string, start: number): number | undefined {
  MODULE_CODE.lastIndex = start;
  if (!MODULE_CODE.test(text)) {
    return undefined;
  }
  EMPTY_LINE.lastIndex = start;
  const ends = Array.from(text.matchAll(EMPTY_LINE), ({ index }) => index);
  let before = 0;
  let next = 0;
  for (const { at, open } of depthsIn(text, start)) {
    if (before === 0 && ends[next]! < at) {
      return ends[next];
    }
    while (ends[next]! < at) {
      next += 1;
    }
    before = open;
  }
  return before === 0 ? ends[next] : ends[0];
}

/** Where the braces at a place close. */
function closeOfBraces(text: string, start: number): number | undefined {
  for (const { at, open } of depthsIn(text, start)) {
    if (open === 0) {
      return at;
    }
  }
  return undefined;
}

/** Where the braces at a place close, if nothing more stands on that line. */
function bracesEnd(text: string, start: number): number | undefined {
  const end = closeOfBraces(text, start);
  REST_OF_LINE.lastIndex = end ?? text.length;
  return REST_OF_LINE.test(text) ? end : undefined;
}

/** A line of a block, with no marks of the quotes around it. */
interface Line {
  from: number;
  to: number;
  /** The line has no text. The first line is never empty, since the block starts in it. */
  isEmpty: boolean;
  /** The line is in a fence, or opens or closes one. A fence that never closes is none. */
  isInFence: boolean;
}

/** How many quotes stand around a place where a block starts. */
function quotesAround(text: string, start: number): number {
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
function endOfQuotes(text: string, start: number, quotes: number): number {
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
function* linesFrom(text: string, start: number, quotes: number): Generator<Line> {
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

/** Where the tag at a place ends, and whether it closes itself. */
function tagAt(text: string, start: number): { end: number; isClosed: boolean } | undefined {
  let at = start + 1;
  for (;;) {
    IN_TAG.lastIndex = at;
    const found = IN_TAG.exec(text);
    if (found === null || found[0] === '<') {
      return undefined;
    }
    const isBraces = found[0] === '{';
    const end = isBraces ? closeOfBraces(text, found.index) : IN_TAG.lastIndex;
    if (end === undefined) {
      return undefined;
    }
    if (found[0].endsWith('>')) {
      return { end, isClosed: found[0] === '/>' };
    }
    at = end;
  }
}

/** Where the first of these marks from a place on ends, in some lines of a block. */
function markFrom(text: string, lines: Iterable<Line>, start: number, mark: RegExp) {
  for (const { from, to } of lines) {
    const at = Math.max(from, start);
    const found = mark.exec(text.slice(at, to));
    if (found !== null) {
      return at + found.index + found[0].length;
    }
  }
  return undefined;
}

/**
 * The lines of a block that are in no fence.
 *
 * @yields Each line.
 */
function* linesInNoFence(text: string, start: number, quotes: number): Generator<Line> {
  for (const line of linesFrom(text, start, quotes)) {
    if (!line.isInFence) {
      yield line;
    }
  }
}

/** Where the last line before an empty one ends, and whether a fence before it holds an empty line. */
function beforeEmptyLine(text: string, start: number, quotes: number) {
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

/**
 * Where a comment in HTML ends, if it does. Its two first dashes can be those of its end, as in
 * `<!-->`.
 */
const commentEnd = (text: string, start: number, quotes: number): number | undefined =>
  markFrom(text, linesFrom(text, start, quotes), start + '<!'.length, COMMENT_END);

/**
 * Where a component or an element ends that has a name which Markdown reads past an empty line. An
 * element ends at the first end tag of its name that is in no fence. A component holds Markdown between
 * its tags. So it ends at the first empty line that is in no fence and in no braces, and so does an
 * element that has no end tag.
 */
function namedEnd(text: string, start: number, quotes: number, name: string): number {
  const last = endOfQuotes(text, start, quotes);
  const read = tagAt(text, start);
  const tag = read && read.end <= last ? read : { end: start, isClosed: false };
  if (!tag.isClosed && !COMPONENT_NAME.test(name)) {
    const endTag = new RegExp(`</${name}[ \\t]*>`);
    const end = markFrom(text, linesInNoFence(text, start, quotes), tag.end, endTag);
    if (end !== undefined) {
      return end;
    }
  }
  let at = tag.end;
  for (;;) {
    const { end } = beforeEmptyLine(text, at, quotes);
    const open = markFrom(text, linesInNoFence(text, at, quotes), at, BRACES_START);
    const close = open === undefined || open > end ? undefined : closeOfBraces(text, open - 1);
    if (close === undefined || close > last) {
      return end;
    }
    at = close;
  }
}

/**
 * Where the lines of another element end, if a fence in them holds an empty line. Markdown alone ends
 * HTML at the first empty line, so it would read the rest of the code in the fence as text.
 */
function elementEnd(text: string, start: number, quotes: number): number | undefined {
  LINE_END.lastIndex = start;
  if (!TAG_LINE.test(text.slice(start, LINE_END.exec(text)!.index))) {
    return undefined;
  }
  const { end, isPastEmpty } = beforeEmptyLine(text, start, quotes);
  return isPastEmpty ? end : undefined;
}

/**
 * Where a comment in HTML, an element or a component ends. A comment that never closes ends at the first
 * empty line that is in no fence, so the rest of the file is no part of it.
 */
function markupEnd(text: string, start: number): number | undefined {
  PAST_EMPTY_LINES.lastIndex = start;
  const opened = PAST_EMPTY_LINES.exec(text);
  const quotes = quotesAround(text, start);
  if (opened === null) {
    return elementEnd(text, start, quotes);
  }
  const [, name] = opened;
  return name === undefined
    ? (commentEnd(text, start, quotes) ?? beforeEmptyLine(text, start, quotes).end)
    : namedEnd(text, start, quotes, name);
}

/** The end of a line whose next line is in the same quote or list. */
const LINE_IN_BLOCK: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    return (code) => {
      effects.enter('lineEnding');
      effects.consume(code);
      effects.exit('lineEnding');
      return (next) => (this.parser.lazy[this.now().line] ? nok(next) : ok(next));
    };
  },
};

/** Whether the parser is at the end of a line, or of what it reads. */
const isLineEnd = (code: Code): boolean => code === null || code < TAB;

/** Whether HTML that the read of an MDX text gives is code, and no element. */
export const isMdxCode = (html: string): boolean => !html.startsWith('<');

/**
 * Reads each block of code of an MDX text as HTML. The code of a module starts at the start of a line
 * after an empty one, and in no quote or list. A block ends where the quote or the list around it does.
 * An MDX file has no indented code: a line with four spaces before it is text, or an element.
 *
 * @param text - The whole text that the parser reads.
 */
export function mdxBlocks(text: string): Extension {
  const construct: Construct = {
    concrete: true,
    tokenize(effects, ok, nok) {
      const { column, offset } = this.now();
      const isModule = column === 1 && !this.interrupt;
      const moduleOrNone = isModule ? moduleEnd(text, offset) : undefined;
      const ends = { '{': bracesEnd, '<': markupEnd }[text[offset]!];
      const end = ends ? ends(text, offset) : moduleOrNone;
      if (end === undefined) {
        return nok;
      }
      const done: State = (code) => {
        effects.exit('htmlFlow');
        return ok(code);
      };
      const line: State = (code) => {
        if (!isLineEnd(code)) {
          effects.consume(code);
          return line;
        }
        effects.exit('htmlFlowData');
        return atLineEnd(code);
      };
      const atLineEnd: State = (code) =>
        code === null || this.now().offset >= end
          ? done(code)
          : effects.check(LINE_IN_BLOCK, lineEnd, done)(code);
      const lineEnd: State = (code) => {
        effects.enter('lineEnding');
        effects.consume(code);
        effects.exit('lineEnding');
        return startOfLine;
      };
      const startOfLine: State = (code) => {
        if (isLineEnd(code)) {
          return atLineEnd(code);
        }
        effects.enter('htmlFlowData');
        return line(code);
      };
      return (code) => {
        effects.enter('htmlFlow');
        return startOfLine(code);
      };
    },
  };
  return {
    flow: Object.fromEntries(STARTS.map((code) => [code, construct])),
    disable: { null: ['codeIndented'] },
  };
}
