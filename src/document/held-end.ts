/** Whether a project holds how many line breaks end a document. */
import { styleFence } from '../compile/code-fences.ts';
import type { CompileFormat } from '../compile/compile-format.ts';
import type { Line, TextInput, TextLayout } from './document-text.ts';
import { compiledSpacing, tightStyles } from './paragraph-spacing.ts';
import { lineMarker } from './paragraph-styles.ts';
import { BoundText } from '../rtf/bound-text.ts';

/** The mark of a quote, where a style writes it at the start of a line. */
const QUOTE_MARK = /^\s*>/;

/** Whether the paragraphs of a style are a quote or a code block, by the format's roles or by the text it writes. */
function writesBlock(name: string, format: CompileFormat): boolean {
  const { prefix = '', paraPrefix = '', suffix = '' } = format.styles.get(name) ?? {};
  return (
    lineMarker(name, format) !== '' ||
    QUOTE_MARK.test(paraPrefix || prefix) ||
    styleFence(name, { prefix, suffix }) !== undefined
  );
}

/**
 * Whether a paragraph's own spacing says how many line breaks stand after it. A style with spacing in
 * the format, and a layout that overrides it, say it for the paragraph. The spacing after a quote or a
 * code block would write the marks of the block once more.
 */
const hasOwnSpacing = (
  format: CompileFormat,
  layout: TextLayout,
  style: string | undefined,
): boolean =>
  compiledSpacing(format, layout, style, undefined) === undefined &&
  (style === undefined || !writesBlock(style, format));

/**
 * Whether the project holds how many line breaks stand after a document's last line: raw markup holds
 * them as text, which the compile can cut, and any other paragraph but a heading by its own spacing.
 */
function holdsEnd(
  { table, raw, style, heading }: Line,
  layout: TextLayout,
  { format, settings }: TextInput,
): boolean {
  if (table || heading !== undefined) {
    return false;
  }
  const own = style === undefined ? undefined : format.styles.get(style);
  const isRaw = raw || (own?.rawMarkup && !own.suffix && !own.paraSuffix);
  return isRaw ? !settings.text.removeTrailingWhitespace : hasOwnSpacing(format, layout, style);
}

/**
 * Whether the last line is an item in no style of a list with inner items and no empty line, where a
 * list style of the project has no space in the format. An inner item takes no list style, and the
 * list says as little of the lines after it as one in that style. A list of numbers and bullets with
 * no item in a style holds its end, as a paragraph does.
 */
function endsTightList(lines: readonly Line[], { project, format }: TextInput): boolean {
  const items = lines.slice(lines.findLastIndex(({ list }) => !list) + 1);
  const tight = tightStyles(format);
  const isMixed = new Set(items.map(({ item }) => item?.isNumbered)).size > 1;
  return (
    items.some(({ item }) => item !== undefined && item.level > 0) &&
    !(isMixed && items.every(({ style }) => style === undefined)) &&
    items.at(-1)!.style === undefined &&
    items.every(({ emptyBefore = 0, emptyAfter = 0 }) => emptyBefore + emptyAfter === 0) &&
    project.styles.some(({ name, lists }) => lists !== undefined && tight.has(name))
  );
}

/** The last line of a document's text, which it marks where it has text and the project holds its end. */
export function withHeldEnd(
  written: readonly { line: Line; content: BoundText }[],
  layout: TextLayout,
  input: TextInput,
): { line: Line; content: BoundText } | undefined {
  const last = written.at(-1);
  if (
    last?.content.text &&
    holdsEnd(last.line, layout, input) &&
    !endsTightList(
      written.map(({ line }) => line),
      input,
    )
  ) {
    last.content = BoundText.marked(last.content, { kind: 'held-end' });
  }
  return last;
}
