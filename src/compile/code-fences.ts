/**
 * A format's fenced code styles: each style whose prefix opens a backtick fence, with any language,
 * and whose suffix closes it. A line of backticks inside one, as long as its fence or longer,
 * ends the fence early. The compile still writes the format's prefix and suffix exactly, and
 * warns, with longer fences in the format as the fix.
 */
import type { BothLooksFix, LookStyleFix } from './look-warnings.ts';
import type { CompileFormat, FormatStyle } from './compile-format.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { StyleDesign } from './format-design.ts';
import {
  fenceLineIn,
  isFenceLineName,
  isListFenceName,
  LIST_FENCE_LINE,
} from '../markdown/fence-words.ts';

/** A line of a prefix that opens a fence of three backticks or more, and ends in a line break. */
const OPENING = /(^|\n)(`{3,})(?=[^`\n]*\n)/;

/** A fence at the end of a prefix, for a style whose first line is what its fence says. */
const OPENING_AT_END = /(^|\n)(`{3,})$/;

/** The fence that a suffix closes in a list item, where another style writes the one that opens. */
const LAST_TICKS = /^ *(`{3,}) *$/m;

/** Where a style's prefix opens its fence. */
const openingOf = (name: string) => (isFenceLineName(name) ? OPENING_AT_END : OPENING);

/** A line that is a run of backticks alone, as Markdown reads a closing fence. */
const TICKS_LINE = /^ {0,3}(`+)[ \t]*$/;

/** A compile warning's one fix: a format whose fenced code styles all get this fence. */
export interface LongerCodeFence {
  /** Which fix it is: longer fences for a format's fenced code styles. */
  kind: 'longer-code-fence';
  /** The format to change, by its name. */
  format: string;
  /** The fence each of its fenced code styles gets. */
  fence: string;
}

/** What a caller can do about a compile warning. */
export type CompileFix = LongerCodeFence | LookStyleFix | BothLooksFix;

/** A line of a document that ends its fenced code style's fence early, or that goes on the fence. */
export interface FenceEnd {
  /** The document's line, counted from 1. */
  line: number;
  /** The backticks on it, or the words that go on the fence. */
  inner: string;
  /** It goes on the fence, as the first line of its block, with no look of what a fence says. */
  isUnmarked?: true;
  /** It goes on the fence, and holds a backtick, with which Markdown reads no fence. */
  breaksFence?: true;
  /** The fenced code style it is in. */
  style: string;
  /** The document an include link brought it in from, by its binder ID, when one did. */
  included?: string;
}

/** A format's fenced code styles, and where the lines of included documents that end them go. */
export interface IncludedFences {
  styles: Map<string, string>;
  ends: FenceEnd[];
}

/** A document with lines that end its fences early. */
export interface FencedDocument {
  document: string;
  item: string;
  ends: FenceEnd[];
}

/** Whether a line of a style's suffix closes the fence: the fence alone, spaces after it aside. */
const closesFence = (line: string, fence: string) => line.trimEnd() === fence;

/** The backtick fence a style's prefix opens and its suffix closes, if it is a fenced code style. */
export function styleFence(
  name: string,
  { prefix, suffix }: Pick<FormatStyle, 'prefix' | 'suffix'>,
) {
  if (isListFenceName(name)) {
    return LAST_TICKS.exec(suffix)?.[1];
  }
  const fence = openingOf(name).exec(prefix)?.[2];
  return fence !== undefined && suffix.split('\n').some((line) => closesFence(line, fence))
    ? fence
    : undefined;
}

/** A style's name with its fence, or nothing when the style has no fence. */
function namedFence([name, style]: [string, FormatStyle]) {
  const fence = styleFence(name, style);
  return fence === undefined ? [] : [[name, fence] as const];
}

/** A format's fenced code styles, by name, each with its fence. */
export function fencedStyles(format: CompileFormat): Map<string, string> {
  return new Map([...format.styles].flatMap(namedFence));
}

/**
 * The backticks of a paragraph whose text ends a fence this long, if it does. A line break in a
 * paragraph is `LINE_BREAK`, which ends no Markdown line, so the paragraph is one line.
 */
export function fenceEnd(text: string, fence: string): string | undefined {
  const run = TICKS_LINE.exec(text)?.[1];
  return run !== undefined && run.length >= fence.length ? run : undefined;
}

/** The other lines a warning counts, as it says them. */
const moreLines = (count: number) => (count === 1 ? '1 more line' : `${count} more lines`);

/**
 * What a block means whose first line is not in the style of what a fence says. A person who deletes
 * that line leaves a line of code in its place, which the compile then writes on the fence. In a list
 * item, that style writes the fence, so the code has none.
 */
const unmarkedMeaning = (style: string, inner: string): string =>
  isListFenceName(style)
    ? `so the compile writes no code fence before "${inner}". Where it is code, put a line with the language before it, in that style.`
    : `so "${inner}" goes on the code fence. Where it is code, put a line with the language before it.`;

/** One warning for each block whose first line is not in the style of what a fence says. */
const unmarkedWarnings = ({ document, item, ends }: FencedDocument): CompileWarning[] =>
  ends
    .filter(({ isUnmarked }) => isUnmarked)
    .map(({ line, inner, style }) => ({
      message: `"${document}", line ${line}: the first line of "${style}" is not in the "${fenceLineIn(style)}" style, ${unmarkedMeaning(style, inner)} Where it is what the fence says, give it the "${fenceLineIn(style)}" style.`,
      item,
    }));

/** One warning for each block whose first line has a backtick, with which Markdown reads no fence. */
const brokenWarnings = ({ document, item, ends }: FencedDocument): CompileWarning[] =>
  ends
    .filter(({ breaksFence }) => breaksFence)
    .map(({ line, inner, style }) => ({
      message: `"${document}", line ${line}: "${inner}" goes on the code fence of "${style}", and Markdown reads no code block after a fence with a backtick. Take the backtick out of the line.`,
      item,
    }));

/**
 * One warning for each document with lines that end its fences early, at its first. Each offers
 * the same fence: one backtick longer than the longest such line in the compile, and never shorter
 * than a fence the format already has, whose code may hold a line just shorter than it.
 */
export function fenceWarnings(
  documents: FencedDocument[],
  format: CompileFormat,
): CompileWarning[] {
  const firstLines = documents.flatMap((each) => [
    ...unmarkedWarnings(each),
    ...brokenWarnings(each),
  ]);
  const ending = documents
    .map((each) => ({
      ...each,
      ends: each.ends.filter(({ isUnmarked, breaksFence }) => !isUnmarked && !breaksFence),
    }))
    .filter(({ ends }) => ends.length > 0);
  if (ending.length === 0) {
    return firstLines;
  }
  const length = Math.max(
    ...ending.flatMap(({ ends }) => ends.map(({ inner }) => inner.length + 1)),
    ...[...fencedStyles(format).values()].map((fence) => fence.length),
  );
  const fence = '`'.repeat(length);
  const early = ending.map(({ document, item, ends: [first, ...rest] }): CompileWarning => {
    const more = rest.length === 0 ? '' : ` and ${moreLines(rest.length)}`;
    return {
      message: `"${document}", line ${first!.line}${more}: a ${first!.inner} line inside "${first!.style}" ends its fence early. Use ${fence} fences in this format's fenced code styles.`,
      item,
      fix: { kind: 'longer-code-fence', format: format.name, fence },
    };
  });
  return [...early, ...firstLines];
}

/** A format's styles, with this fence for each fenced code style, which keeps its language. */
export function longerCodeFences(styles: StyleDesign[], fence: string): StyleDesign[] {
  return styles.map((style) => {
    if (style.name === LIST_FENCE_LINE) {
      return { ...style, prefix: fence };
    }
    const old = styleFence(style.name, style);
    if (old === undefined) {
      return style;
    }
    const prefix = style.prefix.replace(
      openingOf(style.name),
      (_line, start: string) => start + fence,
    );
    const suffix = style.suffix
      .split('\n')
      .map((line) => (closesFence(line.trimStart(), old) ? line.replace(old, () => fence) : line))
      .join('\n');
    return { ...style, prefix, suffix };
  });
}
