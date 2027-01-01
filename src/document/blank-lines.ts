/** The layout's blank line separator, which takes the place of the empty lines of a text. */
import { isBlank, markup } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import type { Line, TextLayout } from './document-text.ts';
import type { ResolvedParagraph } from './resolve-markup.ts';

/** Whether a paragraph holds nothing but spaces, the markers of its styles aside. */
const isSpace = ({ nodes }: ResolvedParagraph): boolean =>
  nodes.every(
    (node) =>
      node.kind === 'style' ||
      (node.kind === 'text' && node.image === undefined && node.text.trim() === ''),
  );

/** The layout's blank line separator, with its setting in a compile that keeps the shapers. */
const separatorOf = ({ blankLineSeparator, shapedAs }: TextLayout): OutputNode => ({
  ...markup(blankLineSeparator!),
  ...(shapedAs === undefined
    ? {}
    : { shapers: [{ layout: shapedAs, settings: ['separators/blank-line'] }] }),
});

/**
 * A line's nodes, or the layout's blank line separator where it takes an empty line's place. With
 * Ignore blank lines using styles, an empty line in a paragraph style goes in `inStyle`: it stays
 * where the styled range of text around it holds content. A line of spaces is content, which stays.
 */
export function withSeparator(
  layout: TextLayout,
  line: Line,
  style: string | undefined,
  paragraph: ResolvedParagraph,
  inStyle: Line[],
): OutputNode[] {
  const { blankLineSeparator, ignoreStyledBlankLines } = layout;
  const { nodes } = line;
  if (!blankLineSeparator) {
    return nodes;
  }
  if (ignoreStyledBlankLines && style && isBlank(nodes)) {
    inStyle.push(line);
    return nodes;
  }
  const isEmpty = isBlank(nodes) || (!ignoreStyledBlankLines && style && isSpace(paragraph));
  return isEmpty ? [separatorOf(layout)] : nodes;
}

/** Each empty line in a style takes the separator, where the style's range holds no content. */
export function separateInStyle(
  lines: readonly Line[],
  inStyle: readonly Line[],
  layout: TextLayout,
): void {
  for (const line of inStyle) {
    if (!rangeHolds(lines, lines.indexOf(line))) {
      line.nodes = [separatorOf(layout)];
    }
  }
}

/** Whether the lines next to a line in the same paragraph style, one after another, hold content. */
function rangeHolds(lines: readonly Line[], at: number): boolean {
  const { style } = lines[at]!;
  const holds = (step: number) => {
    for (let line = at + step; lines[line]?.style === style; line += step) {
      if (!isBlank(lines[line]!.nodes)) {
        return true;
      }
    }
    return false;
  };
  return holds(-1) || holds(1);
}
