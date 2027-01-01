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
const EMPTY_LINE = /\n[ \t]*(?:\n|$)|$/g;

/** What is left of a line that holds nothing more. */
const REST_OF_LINE = /[ \t]*(?:\n|$)/y;

/** A line that starts an element and holds nothing but tags. */
const TAG_LINE = /<(?:[^\n>]*|[^\n]*>)[ \t]*(?:\n|$)/y;

/** The start of a comment in HTML, or of a tag with a name that Markdown reads past an empty line. */
const PAST_EMPTY_LINES = /<(?:!--|(pre|script|style|textarea)(?=[\s>]|$))/iy;

/** The name of a component, which starts with a capital letter in MDX. */
const COMPONENT_NAME = /^[A-Z]/;

/** A tag that closes itself. The `>` of an arrow function in it ends no tag. */
const SELF_CLOSED = /<(?:=>|[^>])*\/>/y;

/** What ends a comment in HTML. */
const COMMENT_END = '-->';

/** A line that opens a fence, or closes one, with the text after its marks. */
const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

/** A fence from the line that opens it to the line that closes it. */
const WHOLE_FENCE = /^[ \t]*(`{3,}|~{3,})(?!~)[^`\n]*\n[^]*?^[ \t]*\1[`~]*[ \t]*$/m;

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

/** Where the braces at a place close, if nothing more stands on that line. */
function bracesEnd(text: string, start: number): number | undefined {
  for (const { at, open } of depthsIn(text, start)) {
    if (open === 0) {
      REST_OF_LINE.lastIndex = at;
      return REST_OF_LINE.test(text) ? at : undefined;
    }
  }
  return undefined;
}

/** Where the first empty line from a place on is, or the end of the text. */
function emptyLineFrom(text: string, start: number): number {
  EMPTY_LINE.lastIndex = start;
  return EMPTY_LINE.exec(text)!.index;
}

/**
 * Where an element closes: at the first end tag of its name that is in no fence. A component holds
 * Markdown between its tags, so it has no end here, whatever element has the same letters.
 */
function closeTagEnd(text: string, start: number, name: string): number | undefined {
  SELF_CLOSED.lastIndex = start;
  if (COMPONENT_NAME.test(name) || SELF_CLOSED.test(text)) {
    return undefined;
  }
  const fenceOrClose = new RegExp(`${WHOLE_FENCE.source}|(</${name}\\s*>)`, 'gm');
  fenceOrClose.lastIndex = start;
  for (const found of text.matchAll(fenceOrClose)) {
    if (found[2] !== undefined) {
      return found.index + found[0].length;
    }
  }
  return undefined;
}

/**
 * Where a comment in HTML, an element or a tag ends. A comment, and an element that Markdown reads past
 * an empty line, go up to their own end. Where that end never comes, they end as each other element and
 * each component does, at the first empty line, so the rest of the file is no part of them.
 */
function markupEnd(text: string, start: number): number | undefined {
  PAST_EMPTY_LINES.lastIndex = start;
  const opened = PAST_EMPTY_LINES.exec(text);
  if (opened === null) {
    return elementEnd(text, start);
  }
  const [, name] = opened;
  const end = name === undefined ? commentEnd(text, start) : closeTagEnd(text, start, name);
  return end ?? elementEnd(text, start) ?? emptyLineFrom(text, start);
}

/** Where a comment in HTML ends. Its two first dashes can be those of its end, as in `<!-->`. */
function commentEnd(text: string, start: number): number | undefined {
  const at = text.indexOf(COMMENT_END, start + '<!'.length);
  return at === -1 ? undefined : at + COMMENT_END.length;
}

/**
 * Where the lines of an element end, if a fence in them holds an empty line. Markdown alone ends HTML
 * at the first empty line, so it would read the rest of the code in the fence as text.
 */
function elementEnd(text: string, start: number): number | undefined {
  TAG_LINE.lastIndex = start;
  if (!TAG_LINE.test(text)) {
    return undefined;
  }
  let at = start;
  let fence: string | undefined;
  let isOver = false;
  for (const line of text.slice(start).split('\n')) {
    const isEmpty = line.trim() === '';
    if (isEmpty && fence === undefined) {
      return isOver ? at - 1 : undefined;
    }
    isOver ||= isEmpty;
    const [, marks, after = ''] = FENCE_LINE.exec(line) ?? [];
    if (fence === undefined) {
      fence = marks;
    } else if (marks?.startsWith(fence) && after.trim() === '') {
      fence = undefined;
    }
    at += line.length + 1;
  }
  return isOver && fence === undefined ? text.length : undefined;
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
