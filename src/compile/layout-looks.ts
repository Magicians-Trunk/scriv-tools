/**
 * What the samples of a layout hold that a design has no key for: the look of each part, and a
 * section prefix or suffix that is more than plain text.
 */
import type { DocumentText } from '../document/document.ts';
import { headerLevel } from './format-left-out.ts';
import { LAYOUT_PARTS } from './layout-styles.ts';
import type { LayoutPart } from './layout-styles.ts';
import { holdsMore } from './own-blocks.ts';
import { sampleLook } from './sample-look.ts';
import { sampleSpacing } from './sample-spacing.ts';
import type { FormattingSample, SectionLayoutModel } from './scrformat-layouts.ts';
import type { Scrformat } from './scrformat.ts';

/** The bold and italics of a text. */
export interface BoldAndItalics {
  /** The text is bold. */
  bold: boolean;
  /** The text is in italics. */
  italic: boolean;
}

/** The look of a part of a layout, as its own sample has it. */
export interface PartLook extends BoldAndItalics {
  /** The HTML header level, or 0 for none. */
  headerLevel: number;
  /** The space before each paragraph, in twips. */
  spaceBefore: number;
  /** The space after each paragraph, in twips. */
  spaceAfter: number;
}

/** What the samples of one layout hold. */
export interface LayoutLooks {
  /** The look of each part that has a sample. */
  parts: Partial<Record<LayoutPart, PartLook>>;
  /** The section prefix, the suffix or both, where one holds more than text in one look. */
  formatted: ('prefix' | 'suffix')[];
  /** The bold and italics of the section prefix. */
  prefix: BoldAndItalics;
  /** The bold and italics of the section suffix. */
  suffix: BoldAndItalics;
  /** Whether text that takes the layout's formatting keeps its tabs and indents. */
  keepsTabs: boolean;
  /** Whether text that takes the layout's formatting keeps an alignment such as centred. */
  keepsAlignment: boolean;
}

/** The bold and italics of a text, which its first words show. */
function textLook(document: DocumentText | undefined): BoldAndItalics {
  const { bold = false, italic = false } = (document && sampleLook(document)) ?? {};
  return { bold, italic };
}

/** The look of a part, from its sample. */
function partLook({ document }: FormattingSample): PartLook {
  const { spaceBefore = 0, spaceAfter = 0 } = sampleSpacing(document) ?? {};
  return {
    ...textLook(document),
    headerLevel: headerLevel(document) ?? 0,
    spaceBefore,
    spaceAfter,
  };
}

/** What the samples of a layout hold. */
const looksOf = (layout: SectionLayoutModel): LayoutLooks => ({
  parts: Object.fromEntries(
    LAYOUT_PARTS.flatMap((part) => {
      const sample = layout.formatting?.[part];
      return sample ? [[part, partLook(sample)]] : [];
    }),
  ),
  formatted: (['prefix', 'suffix'] as const).filter((side) => {
    const document = layout[side]?.document;
    return document !== undefined && holdsMore(document);
  }),
  prefix: textLook(layout.prefix?.document),
  suffix: textLook(layout.suffix?.document),
  keepsTabs: layout.formatting?.preserveTabsAndIndents === true,
  keepsAlignment: layout.formatting?.preserveUncommonAlignment === true,
});

/**
 * What the samples of each layout of a format hold that its design does not.
 *
 * @param format - The format, as its file reads.
 * @returns The looks, by the ID of the layout.
 */
export const layoutLooks = ({ sectionLayouts }: Pick<Scrformat, 'sectionLayouts'>) =>
  new Map(sectionLayouts.map((layout) => [layout.id, looksOf(layout)]));
