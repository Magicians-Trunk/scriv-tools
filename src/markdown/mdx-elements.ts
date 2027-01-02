/** Where a comment in HTML, an element or a component of an MDX text ends. */
import { closeOfBraces } from './code-depth.ts';
import {
  beforeEmptyLine,
  endOfQuotes,
  LINE_END,
  linesFrom,
  linesInNoFence,
  quotesAround,
} from './quoted-lines.ts';
import type { Line } from './quoted-lines.ts';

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
export function markupEnd(text: string, start: number): number | undefined {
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
