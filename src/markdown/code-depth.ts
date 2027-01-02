/** How deep code is in an MDX text, and so where the code of a module, and braces, end. */
import { TextSearch } from './text-search.ts';

/** The start of a line that MDX reads as code of a module. */
const MODULE_CODE = /(?:import|export) /y;

/** A line with nothing on it, or the end of the text. */
const EMPTY_LINE = /\r?\n[ \t]*(?:\r?\n|$)|$/g;

/** What is left of a line that holds nothing more. */
const REST_OF_LINE = /[ \t]*(?:\r?\n|$)/y;

/** What ends a comment that can go over lines. */
export const COMMENT_END = /\*\//g;

/** What ends a comment that goes to the end of its line. */
export const LINE_BREAK = /[\r\n\u2028\u2029]|$/g;

/**
 * What tells how deep code is: the start of a comment, a string, a regular expression, the start of a
 * template string, or a bracket. An address in the text of an element, such as `https://a.b`, starts no
 * comment.
 */
const TOKEN = new RegExp(
  [
    String.raw`/\*`,
    String.raw`(?<!:)//`,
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

/** The brackets that open, and what puts code in a template string. */
const OPENS: ReadonlySet<string> = new Set(['{', '[', '(', '${']);

/** The brackets that close. */
const CLOSES: ReadonlySet<string> = new Set('}])');

/** A part of code that tells how deep it is. */
interface Token {
  index: number;
  end: number;
  /** What it opens, if anything. */
  opens: Open['kind'] | undefined;
  /** Whether it closes what is open. */
  closes: boolean;
}

/** Code in brackets, or a template string, and where it closes. One that never closes has no place. */
interface Open {
  kind: 'code' | 'template';
  close?: number;
}

/** The code in a text. It reads each part of the code once, however many places ask where it ends. */
export class CodeReader {
  readonly search: TextSearch;
  /** What is open at each place that a read came by. */
  readonly #openAt = { code: new Map<number, Open>(), template: new Map<number, Open>() };

  /** @param text - The text that holds the code. */
  constructor(text: string) {
    this.search = new TextSearch(text);
  }

  /** The next token from a place on, in code or in a template string. */
  #next(from: number, kind: Open['kind']): Token | undefined {
    const found = this.search.next(kind === 'code' ? TOKEN : IN_TEMPLATE, from);
    if (found === null) {
      return undefined;
    }
    const [mark] = found;
    const { index } = found;
    const end = index + mark.length;
    const closes = mark === TEMPLATE ? kind === 'template' : CLOSES.has(mark);
    switch (mark) {
      case '/*': {
        const past = this.search.next(COMMENT_END, end);
        return {
          index,
          end: past === null ? end : past.index + past[0].length,
          opens: undefined,
          closes,
        };
      }
      case '//':
        return { index, end: this.search.next(LINE_BREAK, end)!.index, opens: undefined, closes };
      case TEMPLATE:
        return { index, end, opens: closes ? undefined : 'template', closes };
      default:
        return { index, end, opens: OPENS.has(mark) ? 'code' : undefined, closes };
    }
  }

  /** Where what a token opened closes, from the place right after the token. */
  #closeFrom(start: number, kind: Open['kind']): number | undefined {
    const open: Open[] = [{ kind }];
    let at = start;
    for (;;) {
      const last = open.at(-1)!;
      const places = this.#openAt[last.kind];
      const known = places.get(at);
      if (known === undefined) {
        places.set(at, last);
        const token = this.#next(at, last.kind);
        if (token === undefined) {
          return undefined;
        }
        at = token.end;
        if (token.opens !== undefined) {
          open.push({ kind: token.opens });
        }
        if (!token.closes) {
          continue;
        }
      } else if (known.close === undefined) {
        return undefined;
      } else {
        at = known.close;
      }
      last.close = at;
      open.pop();
      if (open.length === 0) {
        return at;
      }
    }
  }

  /** Where the braces at a place close. */
  closeOfBraces(start: number): number | undefined {
    return this.#closeFrom(start + 1, 'code');
  }

  /** Whether nothing more stands on a line from a place on. */
  isLineEnd(at: number): boolean {
    return this.search.after(REST_OF_LINE, at) !== undefined;
  }

  /** Where the braces at a place close, if nothing more stands on that line. */
  bracesEnd(start: number): number | undefined {
    const end = this.closeOfBraces(start);
    return end !== undefined && this.isLineEnd(end) ? end : undefined;
  }

  /**
   * Where the code of a module ends: at the first empty line where nothing is open. Where what is open
   * never closes, it ends at the first empty line.
   */
  moduleEnd(start: number): number | undefined {
    if (this.search.after(MODULE_CODE, start) === undefined) {
      return undefined;
    }
    const first = this.search.next(EMPTY_LINE, start)!.index;
    let at = start;
    for (;;) {
      const empty = this.search.next(EMPTY_LINE, at)!.index;
      const token = this.#next(at, 'code');
      if (token === undefined || empty < token.index) {
        return empty;
      }
      const close = token.opens === undefined ? token.end : this.#closeFrom(token.end, token.opens);
      if (close === undefined) {
        return first;
      }
      at = close;
    }
  }
}
