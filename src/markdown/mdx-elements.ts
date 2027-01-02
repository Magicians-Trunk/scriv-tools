/** Where a comment in HTML, an element or a component of an MDX text ends. */
import { CodeReader } from './code-depth.ts';
import { FencedLines } from './fenced-lines.ts';
import type { Line } from './fenced-lines.ts';
import { TagReader } from './mdx-tags.ts';
import type { Tag } from './mdx-tags.ts';

/** A line that starts an element and holds nothing but tags. */
const TAG_LINE = /<(?:[^>\r\n]*|.*>)[ \t]*(?![^\r\n])/y;

/** The start of a comment in HTML, or of a tag with a name that Markdown reads past an empty line. */
const PAST_EMPTY_LINES = /<(?:!--|(pre|script|style|textarea)(?=[\s>]|$))/iy;

/** The name of a component, which starts with a capital letter in MDX. */
const COMPONENT_NAME = /^[A-Z]/;

/** What ends a comment in HTML. */
const HTML_COMMENT_END = /-->/g;

/** The start of braces or of a tag, and what hides one in text: a backslash, or the backticks of code. */
const CODE_OR_TEXT = /\\.|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|[{<]/g;

/** What starts as a tag and is no address, such as `<https://a.b>`. */
const BROKEN_TAG = /<\/?[$_\p{ID_Start}][\w.$-]*(?:[\s/>{]|$)/uy;

/** What starts a tag or braces on the rest of a line. */
const TAG_OR_BRACES = /[ \t]*(?=[<{])/y;

/** The start of a component, with its name. */
const COMPONENT = /<[A-Z][\w.:-]*/y;

/** An empty line, from the end of the line before it. */
const EMPTY_LINE = /(?:\r\n|\n|\r(?!\n))[^\S\r\n]*(?=[\r\n])/g;

/** What ends a line, or the text. */
const LINE_END = /[\r\n]|$/g;

/** The spaces that a line starts with. */
const INDENT = /[ \t]*/y;

/** Braces or a tag that go over the end of a line, and where they close, if they do. */
interface LongCode {
  close: number | undefined;
}

/** The elements in a text with no marks of quotes. It reads each part of the text once. */
export class ElementReader {
  readonly code: CodeReader;
  readonly #tags: TagReader;
  readonly #lines: FencedLines;
  /** Where each block ends that starts on a line that a read came by, as `#pastCode` gives it. */
  readonly #ends = new Map<number, number>();
  /** The place from which on no end tag of an element closes it, by its name. */
  readonly #noEnds = new Map<string, number>();

  /** @param text - The text. */
  constructor(text: string) {
    this.code = new CodeReader(text);
    this.#tags = new TagReader(this.code);
    this.#lines = new FencedLines(this.code.search);
  }

  /** The tag at a place, or none where no tag of MDX is there. */
  tagAt(start: number): Tag | undefined {
    return this.#tags.tagAt(start);
  }

  /** The braces or the tag on a line that go over its end, the first one. */
  #longCode({ from, to }: Line): LongCode | undefined {
    let past = from;
    for (const { index, 0: mark } of this.code.search.text.slice(from, to).matchAll(CODE_OR_TEXT)) {
      const at = from + index;
      if (at < past || (mark !== '{' && mark !== '<')) {
        continue;
      }
      const close = mark === '{' ? this.code.closeOfBraces(at) : (this.tagAt(at)?.end ?? at);
      if (close === undefined || close > to) {
        return { close };
      }
      past = close;
    }
    return undefined;
  }

  /**
   * Where the tags and the braces that stand side by side from a place on end, if nothing else is on
   * their lines. MDX reads them as elements, and as text beside any other words.
   */
  #aloneEnd(start: number): number | undefined {
    const { search } = this.code;
    let at: number | undefined = start;
    while (at !== undefined && !this.code.isLineEnd(at)) {
      const next: number | undefined = search.after(TAG_OR_BRACES, at);
      if (next === undefined) {
        return undefined;
      }
      at = search.text[next] === '{' ? this.code.closeOfBraces(next) : this.tagAt(next)?.end;
    }
    return at;
  }

  /**
   * Whether words stand after a component on the line that it ends on. MDX reads such a line as a
   * paragraph, whatever the name of the component. The component closes itself, or its end tag is on the
   * line that its tag ends on.
   */
  hasWordsAfter(start: number): boolean {
    const { search } = this.code;
    const nameEnd = search.after(COMPONENT, start);
    const tag = nameEnd === undefined ? undefined : this.tagAt(start);
    if (tag === undefined) {
      return false;
    }
    if (tag.isClosed) {
      return this.#aloneEnd(tag.end) === undefined;
    }
    const endTag = `</${search.text.slice(start + 1, nameEnd)}>`;
    const line = search.text.slice(tag.end, search.next(LINE_END, tag.end)!.index);
    const at = line.indexOf(endTag);
    return at >= 0 && this.#aloneEnd(tag.end + at + endTag.length) === undefined;
  }

  /**
   * Where the end tag of an element ends, past each element of the same name in it. A tag in a fence is
   * none. Where an element in it never ends, it is the first end tag of the name.
   */
  #endTagEnd(start: number, tagEnd: number, name: string): number | undefined {
    if (start >= (this.#noEnds.get(name) ?? Infinity)) {
      return undefined;
    }
    const { text } = this.code.search;
    const tags = new RegExp(`</${name}[ \\t]*>|<${name}(?=[\\s/>]|$)`);
    let [open, at] = [1, tagEnd];
    let first: number | undefined;
    for (const { from, to } of this.#lines.inNoFence(start)) {
      at = Math.max(at, from);
      for (;;) {
        const found = tags.exec(text.slice(at, to));
        if (found === null) {
          break;
        }
        const [mark] = found;
        const place = at + found.index;
        at = place + mark.length;
        if (mark.endsWith('>')) {
          open -= 1;
          first ??= at;
        } else {
          const tag = this.tagAt(place);
          open += tag?.isClosed === false ? 1 : 0;
          at = tag?.end ?? at;
        }
        if (open === 0) {
          return at;
        }
      }
    }
    if (first === undefined) {
      this.#noEnds.set(name, start);
    }
    return first;
  }

  /** Where the last line before the first empty one that is in no fence, in no braces and in no tag ends. */
  #pastCode(start: number): number {
    const { search } = this.code;
    const passed: number[] = [];
    let at = start;
    let end: number | undefined;
    while (end === undefined) {
      let long: LongCode | undefined;
      let to = at;
      for (const line of this.#lines.from(at)) {
        if (line.isEmpty && !line.isInFence) {
          break;
        }
        ({ to } = line);
        if (line.isInFence) {
          continue;
        }
        const first = search.after(INDENT, line.from)!;
        end = this.#ends.get(first);
        if (end !== undefined) {
          break;
        }
        passed.push(first);
        long = this.#longCode(line);
        if (long !== undefined) {
          break;
        }
      }
      if (long?.close === undefined) {
        // Braces that never close hold no empty line.
        end ??= long === undefined ? to : this.#lines.beforeEmptyLine(at);
      } else {
        at = long.close;
      }
    }
    for (const place of passed) {
      this.#ends.set(place, end);
    }
    return end;
  }

  /**
   * Where a component or an element ends that has a name which Markdown reads past an empty line. An
   * element ends at its own end tag. A component holds Markdown between its tags. So it ends at the first
   * empty line that is in no fence and in no code, and so does an element that has no end tag.
   */
  #namedEnd(start: number, name: string): number {
    const tag = this.tagAt(start) ?? { end: start, isClosed: false };
    const end =
      tag.isClosed || COMPONENT_NAME.test(name) ? undefined : this.#endTagEnd(start, tag.end, name);
    return end ?? this.#pastCode(tag.end);
  }

  /**
   * Where the lines of another element end. Markdown alone reads a tag over lines, or one with braces in
   * it, as text. It also ends HTML at the first empty line, so it would read the rest of the code in a
   * fence or in braces as text. A tag that MDX can't read keeps its lines too. Right under text, an
   * element is text of that paragraph, unless it holds an empty line.
   */
  #elementEnd(start: number, isUnderText: boolean): number | undefined {
    const { search } = this.code;
    const alone = this.#aloneEnd(start);
    const isUnread =
      search.after(BROKEN_TAG, start) !== undefined && this.tagAt(start) === undefined;
    if (!isUnderText && (alone !== undefined || isUnread)) {
      return this.#pastCode(alone ?? start);
    }
    const empty = search.next(EMPTY_LINE, start);
    if (empty === null || (alone === undefined && search.after(TAG_LINE, start) === undefined)) {
      return undefined;
    }
    const end = this.#pastCode(alone ?? start);
    return empty.index < end ? end : undefined;
  }

  /**
   * Where a comment in HTML, an element or a component ends. A comment that never closes ends at the
   * first empty line that is in no fence, so the rest of the file is no part of it.
   *
   * @param start - Where the markup starts.
   * @param isUnderText - Whether a line of text is right above it.
   */
  markupEnd(start: number, isUnderText: boolean): number | undefined {
    const { search } = this.code;
    const opened = search.after(PAST_EMPTY_LINES, start);
    if (opened === undefined) {
      return this.#elementEnd(start, isUnderText);
    }
    const name = search.text.slice(start + 1, opened);
    if (name !== '!--') {
      return this.#namedEnd(start, name);
    }
    // The two first dashes of a comment can be those of its end, as in `<!-->`.
    const end = search.next(HTML_COMMENT_END, start + '<!'.length);
    return end === null ? this.#lines.beforeEmptyLine(start) : end.index + end[0].length;
  }
}
