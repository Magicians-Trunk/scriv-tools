/** The empty lines that paragraph spacing comes to round a section's title line. */
import { linesOf } from '../document/paragraph-spacing.ts';
import type { SpacingLines } from '../document/paragraph-spacing.ts';
import { lineMarker } from '../document/paragraph-styles.ts';
import type { CompileFormat } from './compile-format.ts';
import { isEmptyLine } from './layout-lines.ts';
import { SINGLE_RETURN } from './section-layout.ts';
import type { SectionLayout } from './section-layout.ts';

/**
 * Whether the empty line after a layout's title takes the title's spacing too, so that the empty lines
 * come twice.
 */
export function doublesTitleSpace(
  { titles, titleSpacing }: SectionLayout,
  { paragraphSpacing }: CompileFormat,
): boolean {
  const { before, after } = linesOf(titleSpacing);
  return paragraphSpacing && !titles.runIn && before + after > 0;
}

/** What the spacing of a title line writes round it. */
export interface TitleSpace {
  /** The empty lines before the title, or before a prefix that runs into it. */
  before: string;
  /** The line breaks after the title line, in place of `gap`. */
  after: (gap: string) => string;
  /** The empty lines after a title line that ends its section. */
  end: string;
}

/** A title line in a format that turns no spacing into empty lines. */
const NO_SPACE: TitleSpace = { before: '', after: (gap) => gap, end: '' };

/** Some empty lines. */
const empty = (count: number, marker = ''): string => `${marker}${SINGLE_RETURN}`.repeat(count);

/** The spacing of the title line where the layout's prefix runs into it: the prefix's own. */
function prefixSpace(
  { prefixLines, prefixSpacing, prefixStyle, prefixAfterTitle }: SectionLayout,
  format: CompileFormat,
): (SpacingLines & { marker: string }) | undefined {
  const [only, ...others] = prefixLines;
  if (prefixAfterTitle || !only || others.length > 0 || isEmptyLine(only)) {
    return undefined;
  }
  return {
    ...linesOf(prefixSpacing),
    marker: prefixStyle === undefined ? '' : lineMarker(prefixStyle, format),
  };
}

/**
 * What the paragraph spacing of a section's title line writes, as Scrivener 3.5.2 does with Convert
 * to plain text on. The line takes the spacing of its first text: that of a prefix with one
 * paragraph, which runs into the title, or that of the title. The empty line after the title is a
 * paragraph with the title's spacing too.
 *
 * @param layout - The section's layout.
 * @param format - The format.
 * @returns The empty lines round the title line. A title that runs into the text has none.
 */
export function titleSpace(layout: SectionLayout, format: CompileFormat): TitleSpace {
  if (!format.paragraphSpacing || layout.titles.runIn) {
    return NO_SPACE;
  }
  const title = linesOf(layout.titleSpacing);
  const { before, after, marker } = prefixSpace(layout, format) ?? { ...title, marker: '' };
  const line = empty(after, marker);
  const next = `${empty(title.before)}${SINGLE_RETURN}${empty(title.after)}`;
  return {
    before: empty(before),
    after: (gap) => `${SINGLE_RETURN}${line}${next.repeat(gap.length - 1)}`,
    end: `${SINGLE_RETURN}${marker}`.repeat(after),
  };
}
