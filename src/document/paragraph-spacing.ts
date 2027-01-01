/** The spacing that a compile gives a paragraph, and the empty lines that the spacing comes to. */
import type { CompileFormat } from '../compile/compile-format.ts';
import type { Line, TextLayout } from './document-text.ts';
import type { ParagraphSpacing } from '../compile/sample-spacing.ts';
import type { Shaper } from '../rtf/shaper.ts';
import type { ResolvedParagraph } from './resolve-markup.ts';

/** The twips in a point. */
const TWIPS = 20;

/** The size of text that names none, in points. */
export const DEFAULT_SIZE = 12;

/**
 * The empty lines that a space comes to: its points divided by the size of the text, rounded. 28
 * points at 12 is two, to match L&L manual 24.13, Transformations. 28 points at 24 is one, as
 * Scrivener 3.5.2 writes it.
 *
 * @param twips - The space.
 * @param size - The size of the text, in points.
 */
export const emptyLines = (twips = 0, size = DEFAULT_SIZE) => Math.round(twips / (size * TWIPS));

/** The space that comes to a number of empty lines, as `emptyLines` counts them, in points. */
export const spaceOfLines = (lines: number, size = DEFAULT_SIZE) => lines * size;

/** The empty lines before and after a paragraph. */
export interface SpacingLines {
  /** Those before it. */
  before: number;
  /** Those after it. */
  after: number;
}

/** The empty lines that a paragraph's spacing comes to, those before it and after it apart. */
export const linesOf = ({
  spaceBefore,
  spaceAfter,
  size,
}: ParagraphSpacing = {}): SpacingLines => ({
  before: emptyLines(spaceBefore, size),
  after: emptyLines(spaceAfter, size),
});

/** Whether a paragraph's spacing comes to any empty line. */
export function hasLines(spacing: ParagraphSpacing | undefined): boolean {
  const { before, after } = linesOf(spacing);
  return before + after > 0;
}

/**
 * The spacing "Convert to plain text" turns into empty lines: what the compile's formatting gives a
 * paragraph in a style, or in none. A style of the format with formatting of its own gives its own.
 * Text in no style, or in the layout's style for it, takes the spacing of a layout that overrides
 * it. Other text keeps the editor's, as styled text does under an override.
 */
export function compiledSpacing(
  format: CompileFormat,
  layout: TextLayout,
  style: string | undefined,
  editor: ResolvedParagraph['spacing'],
): ResolvedParagraph['spacing'] {
  const own = style === undefined ? undefined : format.styles.get(style)?.spacing;
  const unstyled = style === undefined || style === layout.styles?.paragraph;
  return own ?? (unstyled ? layout.textSpacing : undefined) ?? editor;
}

/** The setting that turns paragraph spacing into empty lines. */
export const SPACING_ON: Shaper = { settings: ['transformations/paragraph-spacing'] };

/**
 * The settings that give a paragraph its empty lines, as `compiledSpacing` takes them. The spacing of
 * the editor is no setting of the compile.
 */
export function spacingShapers(
  { styles }: Pick<CompileFormat, 'styles'>,
  { shapedAs, styles: given, textSpacing }: TextLayout,
  style: string | undefined,
): Shaper[] {
  if (style !== undefined && styles.get(style)?.spacing) {
    return [SPACING_ON, { style, settings: ['styles/paragraph-spacing'] }];
  }
  const isUnstyled = style === undefined || style === given?.paragraph;
  return isUnstyled && textSpacing && shapedAs !== undefined
    ? [
        SPACING_ON,
        {
          layout: shapedAs,
          settings: ['section-layouts/override-formatting', 'section-layouts/text-spacing'],
        },
      ]
    : [SPACING_ON];
}

/** The styles whose own spacing in a format comes to no empty line. */
export const tightStyles = ({ styles }: Pick<CompileFormat, 'styles'>): Set<string> =>
  new Set(
    [...styles].flatMap(([name, { spacing }]) =>
      spacing !== undefined && !hasLines(spacing) ? [name] : [],
    ),
  );

/**
 * The empty lines that a format writes before and after a paragraph for its spacing, where it turns
 * spacing into empty lines.
 *
 * @param format - The compile format.
 * @param layout - What the section layout sets for the text.
 * @param style - The paragraph's style, if it is in one.
 * @param editor - The paragraph's spacing in the editor.
 */
export function spacingLines(
  format: CompileFormat,
  layout: TextLayout,
  style: string | undefined,
  editor: ResolvedParagraph['spacing'],
): SpacingLines {
  return linesOf(compiledSpacing(format, layout, style, editor));
}

/**
 * The empty lines between the first line of a text and the line of the section above it, as Scrivener
 * 3.5.2 writes them: those of its spacing, or the one that sets a list or a table apart from an ID.
 */
export function emptyUnder(
  { emptyBefore = 0, list, table }: Pick<Line, 'emptyBefore' | 'list' | 'table'>,
  under: TextLayout['under'],
): number {
  if (under === undefined) {
    return 0;
  }
  return under === 'identifier' && (list || table) ? Math.max(emptyBefore, 1) : emptyBefore;
}
