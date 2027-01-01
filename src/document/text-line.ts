/** A paragraph's line of the compiled text, before a list numbers it, and the hashes of its heading. */
import { isBlank, markup } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import type { Line, TextInput, TextLayout } from './document-text.ts';
import { isNumbered, unconvertedMarker } from './list-items.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { compiledSpacing, linesOf, SPACING_ON, spacingShapers } from './paragraph-spacing.ts';
import { keepsAsTyped, lineMarker, paragraphShapers } from './paragraph-styles.ts';
import type { ResolvedParagraph } from './resolve-markup.ts';
import { typedLine } from './unwritten-text.ts';

/**
 * The hashes of a paragraph with an HTML header level, which the conversion of rich text writes. A
 * paragraph in a style takes the style's level alone, as Scrivener 3.5.2 writes it. Text that stays
 * as typed has none.
 */
export function headingHashes(
  { style: name, heading, raw, nodes }: Line,
  { format, settings }: TextInput,
): OutputNode[] {
  const style = name === undefined ? undefined : format.styles.get(name);
  const level = name === undefined ? heading : style?.headerLevel;
  const { richText } = settings.text;
  const isTyped = raw || (style && keepsAsTyped({ name: name!, style }, format));
  return richText && level !== undefined && !isTyped && !isBlank(nodes)
    ? [markup(`${'#'.repeat(level)} `)]
    : [];
}

/** Keeps the settings that shaped a line, in a compile that keeps them. */
function shapeLine(line: Line, { named }: BuiltParagraph, input: TextInput): void {
  if (!input.keepsShapers) {
    return;
  }
  const isHeading = named !== undefined && !line.list && headingHashes(line, input).length > 0;
  line.shapers = [
    ...(named ? paragraphShapers(named, isHeading, input.format) : []),
    ...(line.list ? [{ settings: ['text-to-markdown/lists' as const] }] : []),
  ];
}

/**
 * A paragraph's line, before a list numbers it: its text, style, source and spacing. Without list
 * conversion, a list item is a plain line after its marker. The `first` paragraph takes the
 * layout's lead spacing, when it has some.
 */
export function paragraphLine(
  paragraph: ResolvedParagraph,
  run: BuiltParagraph,
  input: TextInput,
  layout: TextLayout,
  first: boolean,
): Line {
  const { format, settings, keepsShapers } = input;
  const { list } = paragraph;
  const plain =
    list && !settings.text.convertLists ? [unconvertedMarker(list), ...run.nodes] : undefined;
  const line: Line = {
    nodes: plain ?? run.nodes,
    list: list !== undefined && !plain,
    ...typedLine(paragraph.nodes),
  };
  if (list && line.list) {
    line.item = { level: list.level, isNumbered: isNumbered(list) };
  }
  if (run.style) {
    line.style = run.style;
    line.marker = paragraph.fromCell ? '' : lineMarker(run.style, format);
  }
  if (paragraph.raw) {
    line.raw = true;
  }
  if (paragraph.heading !== undefined) {
    line.heading = paragraph.heading;
  }
  if (run.openedPrefix) {
    line.opens = true;
  }
  if (run.open.paragraph) {
    line.goesOn = true;
  }
  if (paragraph.source !== undefined) {
    line.source = paragraph.source;
  }
  if (format.paragraphSpacing) {
    // A layout's prefix that runs into the paragraph gives it the spacing of the prefix.
    const lead = first ? layout.leadSpacing : undefined;
    const spacing = lead ?? compiledSpacing(format, layout, run.style, paragraph.spacing);
    const { before, after } = linesOf(spacing);
    line.emptyBefore = before;
    line.emptyAfter = after;
    if (keepsShapers) {
      line.spacers = lead ? [SPACING_ON] : spacingShapers(format, layout, run.style);
    }
  }
  shapeLine(line, run, input);
  return line;
}
