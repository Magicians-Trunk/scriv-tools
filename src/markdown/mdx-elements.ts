/** Where a comment in HTML, an element or a component of an MDX text ends. */
import { closeOfBraces, REST_OF_LINE } from './code-depth.ts';
import { tagAt } from './mdx-tags.ts';
import {
  beforeEmptyLine,
  LINE_END,
  linesFrom,
  linesInNoFence,
  withoutQuotes,
} from './quoted-lines.ts';

/** A line that starts an element and holds nothing but tags. */
const TAG_LINE = /^<(?:[^>]*|.*>)[ \t]*$/;

/** The start of a comment in HTML, or of a tag with a name that Markdown reads past an empty line. */
const PAST_EMPTY_LINES = /<(?:!--|(pre|script|style|textarea)(?=[\s>]|$))/iy;

/** The name of a component, which starts with a capital letter in MDX. */
const COMPONENT_NAME = /^[A-Z]/;

/** What ends a comment in HTML. */
const COMMENT_END = /-->/;

/** The start of braces or of a tag, and what hides one in text: a backslash, or the backticks of code. */
const CODE_OR_TEXT = /\\.|(?<!`)(`+)(?!`).*?(?<!`)\1(?!`)|[{<]/g;

/** What starts as a tag and is no address, such as `<https://a.b>`. */
const BROKEN_TAG = /^<\/?[$_\p{ID_Start}][\w.$-]*(?:[\s/>{]|$)/u;

/** What starts a tag or braces on the rest of a line. */
const TAG_OR_BRACES = /[ \t]*([<{])/y;

/** The start of a component, with its name. */
const COMPONENT = /<([A-Z][\w.:-]*)/y;

/** Where the next braces or the next tag from a place on that go over the end of a line close, up to `end`. */
function nextClose(text: string, start: number, end: number): number | undefined {
  let past = start;
  for (const { from, to } of linesInNoFence(text, start)) {
    if (from >= end) {
      break;
    }
    for (const { index, 0: mark } of text.slice(from, to).matchAll(CODE_OR_TEXT)) {
      const at = from + index;
      if (at < past || (mark !== '{' && mark !== '<')) {
        continue;
      }
      const close = mark === '{' ? closeOfBraces(text, at) : (tagAt(text, at)?.end ?? at);
      if (close === undefined || close > to) {
        return close;
      }
      past = close;
    }
  }
  return undefined;
}

/**
 * Where the tags and the braces that stand side by side from a place on end, if nothing else is on their
 * lines. MDX reads them as elements, and as text beside any other words.
 */
function aloneEnd(text: string, start: number): number | undefined {
  let at: number | undefined = start;
  while (at !== undefined) {
    REST_OF_LINE.lastIndex = at;
    if (REST_OF_LINE.test(text)) {
      return at;
    }
    TAG_OR_BRACES.lastIndex = at;
    const mark = TAG_OR_BRACES.exec(text)?.[1];
    if (mark === undefined) {
      return undefined;
    }
    const next = TAG_OR_BRACES.lastIndex - 1;
    at = mark === '{' ? closeOfBraces(text, next) : tagAt(text, next)?.end;
  }
  return undefined;
}

/** The text from a place up to the end of its line. */
function restOfLine(text: string, start: number): string {
  LINE_END.lastIndex = start;
  return text.slice(start, LINE_END.exec(text)!.index);
}

/**
 * Whether words stand after a component on the line that it ends on. MDX reads such a line as a
 * paragraph, whatever the name of the component. The component closes itself, or its end tag is on the
 * line that its tag ends on.
 */
export function hasWordsAfter(source: string, start: number): boolean {
  COMPONENT.lastIndex = start;
  const name = COMPONENT.exec(source)?.[1];
  if (name === undefined) {
    return false;
  }
  const text = withoutQuotes(source, start);
  const tag = tagAt(text, start);
  if (tag === undefined) {
    return false;
  }
  if (tag.isClosed) {
    return aloneEnd(text, tag.end) === undefined;
  }
  const endTag = `</${name}>`;
  const at = restOfLine(text, tag.end).indexOf(endTag);
  return at >= 0 && aloneEnd(text, tag.end + at + endTag.length) === undefined;
}

/** Where a tag in a sentence ends, as MDX reads it. */
export const inlineTagEnd = (source: string, start: number): number | undefined =>
  tagAt(withoutQuotes(source, start), start)?.end;

/**
 * Where a comment in HTML ends, if it does. Its two first dashes can be those of its end, as in
 * `<!-->`.
 */
function commentEnd(text: string, start: number): number | undefined {
  for (const { from, to } of linesFrom(text, start)) {
    const at = Math.max(from, start + '<!'.length);
    const found = COMMENT_END.exec(text.slice(at, to));
    if (found !== null) {
      return at + found.index + found[0].length;
    }
  }
  return undefined;
}

/**
 * Where the end tag of an element ends, past each element of the same name in it. A tag in a fence is
 * none. Where an element in it never ends, it is the first end tag of the name.
 */
function endTagEnd(text: string, start: number, tagEnd: number, name: string): number | undefined {
  const tags = new RegExp(`</${name}[ \\t]*>|<${name}(?=[\\s/>]|$)`);
  let [open, at] = [1, tagEnd];
  let first: number | undefined;
  for (const { from, to } of linesInNoFence(text, start)) {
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
        const tag = tagAt(text, place);
        open += tag?.isClosed === false ? 1 : 0;
        at = tag?.end ?? at;
      }
      if (open === 0) {
        return at;
      }
    }
  }
  return first;
}

/** Where the first empty line from a place on is that is in no fence, in no braces and in no tag. */
function pastCode(text: string, start: number): number {
  let at = start;
  for (;;) {
    const end = beforeEmptyLine(text, at);
    const close = nextClose(text, at, end);
    if (close === undefined) {
      return end;
    }
    at = close;
  }
}

/**
 * Where a component or an element ends that has a name which Markdown reads past an empty line. An
 * element ends at its own end tag. A component holds Markdown between its tags. So it ends at the first
 * empty line that is in no fence and in no code, and so does an element that has no end tag.
 */
function namedEnd(text: string, start: number, name: string): number {
  const tag = tagAt(text, start) ?? { end: start, isClosed: false };
  const end =
    tag.isClosed || COMPONENT_NAME.test(name) ? undefined : endTagEnd(text, start, tag.end, name);
  return end ?? pastCode(text, tag.end);
}

/** Whether an empty line of a block stands before a place. */
const holdsEmptyLine = (text: string, start: number, end: number): boolean =>
  Array.from(linesFrom(text.slice(0, end), start)).some(({ isEmpty }) => isEmpty);

/**
 * Where the lines of another element end. Markdown alone reads a tag over lines, or one with braces in
 * it, as text. It also ends HTML at the first empty line, so it would read the rest of the code in a
 * fence or in braces as text. A tag that MDX can't read keeps its lines too. Right under text, an element
 * is text of that paragraph, unless it holds an empty line.
 */
function elementEnd(text: string, start: number, isUnderText: boolean): number | undefined {
  const alone = aloneEnd(text, start);
  const isUnread = BROKEN_TAG.test(restOfLine(text, start)) && tagAt(text, start) === undefined;
  const end = pastCode(text, alone ?? start);
  if ((alone !== undefined || isUnread) && !isUnderText) {
    return end;
  }
  const isElement = alone !== undefined || TAG_LINE.test(restOfLine(text, start));
  return isElement && holdsEmptyLine(text, start, end) ? end : undefined;
}

/**
 * Where a comment in HTML, an element or a component ends. A comment that never closes ends at the first
 * empty line that is in no fence, so the rest of the file is no part of it.
 *
 * @param source - The whole text.
 * @param start - Where the markup starts.
 * @param isUnderText - Whether a line of text is right above it.
 */
export function markupEnd(source: string, start: number, isUnderText: boolean): number | undefined {
  const text = withoutQuotes(source, start);
  PAST_EMPTY_LINES.lastIndex = start;
  const opened = PAST_EMPTY_LINES.exec(text);
  if (opened === null) {
    return elementEnd(text, start, isUnderText);
  }
  const [, name] = opened;
  return name === undefined
    ? (commentEnd(text, start) ?? beforeEmptyLine(text, start))
    : namedEnd(text, start, name);
}
