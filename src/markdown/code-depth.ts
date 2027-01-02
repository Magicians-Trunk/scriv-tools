/** How deep code is in an MDX text, and so where the code of a module, and braces, end. */

/** The start of a line that MDX reads as code of a module. */
const MODULE_CODE = /(?:import|export) /y;

/** A line with nothing on it, or the end of the text. */
const EMPTY_LINE = /\r?\n[ \t]*(?:\r?\n|$)|$/g;

/** What is left of a line that holds nothing more. */
export const REST_OF_LINE = /[ \t]*(?:\r?\n|$)/y;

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
export function moduleEnd(text: string, start: number): number | undefined {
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
export function closeOfBraces(text: string, start: number): number | undefined {
  for (const { at, open } of depthsIn(text, start)) {
    if (open === 0) {
      return at;
    }
  }
  return undefined;
}

/** Where the braces at a place close, if nothing more stands on that line. */
export function bracesEnd(text: string, start: number): number | undefined {
  const end = closeOfBraces(text, start);
  REST_OF_LINE.lastIndex = end ?? text.length;
  return REST_OF_LINE.test(text) ? end : undefined;
}
