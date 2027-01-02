/** The tags of the elements of an MDX text, as MDX itself reads them. */
import { COMMENT_END, LINE_BREAK } from './code-depth.ts';
import type { CodeReader } from './code-depth.ts';

/** A tag: where it ends, and whether it closes itself. */
export interface Tag {
  /** The place right after it. */
  end: number;
  /** Whether it ends its own element, as `<A />` does. */
  isClosed: boolean;
}

/** White space, with line ends. */
const WHITE = /\s*/y;

/** The name of an element or an attribute, or a part of one. */
const NAME = /[$_\p{ID_Start}][$\-\u200C\u200D\p{ID_Continue}]*/uy;

/** What stands between two parts of the name of an element. */
const PART_MARK = /[.:]/y;

/** A value with no marks around it. */
const BARE_VALUE = /[^\s"'=<>`{]+/y;

/** The marks around a string. */
const QUOTES: ReadonlyMap<string | undefined, RegExp> = new Map([
  ['"', /"/g],
  ["'", /'/g],
]);

/** The tags in a text. It reads each part of a tag once, however many places ask for it. */
export class TagReader {
  readonly #code: CodeReader;
  /** The tag that goes on at each place between two attributes that a read came by. */
  readonly #tags = new Map<number, Tag | undefined>();

  /** @param code - The code of the text that holds the tags. */
  constructor(code: CodeReader) {
    this.#code = code;
  }

  /** The tag at a place, or none where no tag of MDX is there. */
  tagAt(start: number): Tag | undefined {
    const passed: number[] = [];
    let tag: Tag | undefined;
    let at = this.#afterStart(start);
    while (at !== undefined && tag === undefined) {
      if (this.#tags.has(at)) {
        tag = this.#tags.get(at);
        break;
      }
      passed.push(at);
      const next = this.#afterSpace(at);
      tag = this.#endAt(next);
      at = this.#afterAttribute(next);
    }
    for (const place of passed) {
      this.#tags.set(place, tag);
    }
    return tag;
  }

  /** The first character from a place on that is no white space and in no comment. MDX takes no comment there, and a file can have one. */
  #afterSpace(from: number): number {
    const { search } = this.#code;
    const { text } = search;
    let at = from;
    for (;;) {
      const next: number = search.after(WHITE, at)!;
      const end = text.startsWith('/*', next) ? search.next(COMMENT_END, next + 2) : null;
      if (end !== null) {
        at = end.index + end[0].length;
      } else if (next > at && text.startsWith('//', next)) {
        // The address in `<https://a.b>` has no white space before its slashes.
        at = search.next(LINE_BREAK, next)!.index;
      } else {
        return next;
      }
    }
  }

  /** The place right after a mark that stands after white space, or none where another one does. */
  #afterMark(from: number, mark: RegExp | string): number | undefined {
    const { search } = this.#code;
    const at = this.#afterSpace(from);
    if (typeof mark === 'string') {
      return search.text.startsWith(mark, at) ? at + mark.length : undefined;
    }
    return search.after(mark, at);
  }

  /** The place right after the start of a tag and its name. Only `<>` and `</>` have none. */
  #afterStart(start: number): number | undefined {
    const { search } = this.#code;
    const { text } = search;
    if (text[start] !== '<') {
      return undefined;
    }
    const first = text[start + 1] === '/' ? this.#afterSpace(start + 2) : start + 1;
    let at = search.after(NAME, first);
    if (at === undefined) {
      return text[first] === '>' ? first : undefined;
    }
    for (;;) {
      const next: number | undefined = this.#afterNamePart(at, PART_MARK);
      if (next === undefined) {
        return at;
      }
      at = next;
    }
  }

  /** The place right after a mark and the part of a name that it starts. */
  #afterNamePart(from: number, mark: RegExp | string): number | undefined {
    const at = this.#afterMark(from, mark);
    return at === undefined ? undefined : this.#afterMark(at, NAME);
  }

  /** The tag that ends at a place. */
  #endAt(at: number): Tag | undefined {
    const { text } = this.#code.search;
    if (text[at] === '>') {
      return { end: at + 1, isClosed: false };
    }
    const end = text[at] === '/' ? this.#afterMark(at + 1, '>') : undefined;
    return end === undefined ? undefined : { end, isClosed: true };
  }

  /** The place right after an attribute, or after braces with attributes in them. */
  #afterAttribute(at: number): number | undefined {
    const { search } = this.#code;
    if (search.text[at] === '{') {
      return this.#code.closeOfBraces(at);
    }
    const name = search.after(NAME, at);
    if (name === undefined) {
      return undefined;
    }
    const whole = this.#afterNamePart(name, ':') ?? name;
    const equals = this.#afterMark(whole, '=');
    return equals === undefined ? whole : this.#afterValue(this.#afterSpace(equals));
  }

  /** The place right after the value of an attribute. */
  #afterValue(at: number): number | undefined {
    const { search } = this.#code;
    const mark = search.text[at];
    if (mark === '{') {
      return this.#code.closeOfBraces(at);
    }
    const quote = QUOTES.get(mark);
    if (quote === undefined) {
      return search.after(BARE_VALUE, at);
    }
    const end = search.next(quote, at + 1);
    return end === null ? undefined : end.index + 1;
  }
}
