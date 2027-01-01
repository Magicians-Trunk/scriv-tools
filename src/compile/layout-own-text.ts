/**
 * Whether a layout writes text of its own around the item's text, which no item gives back.
 */
import { writesNothing } from './layout-lines.ts';
import type { SectionLayout, TitleOptions } from './section-layout.ts';

/** The fields of a layout that say whether it writes text of its own. */
export type OwnTextFields = Pick<
  SectionLayout,
  | 'includeMetadata'
  | 'prefixLines'
  | 'prefixBlocks'
  | 'suffixLines'
  | 'suffixBlocks'
  | 'uppercasedWords'
  | 'blankLineSeparator'
> & {
  /** What the layout writes around the title. */
  titles: Pick<TitleOptions, 'typedPrefix' | 'typedSuffix'>;
};

/**
 * Whether a layout writes text of its own around the item's text: the metadata, a prefix or a suffix
 * of the title or of the section, capitals for the first words, or text for each empty line. The
 * item gives back its title, its synopsis and its notes, so they are none of it.
 *
 * @param layout - The layout.
 * @returns Whether the compiled section holds text that the item does not give.
 */
export function writesOwnText(layout: OwnTextFields): boolean {
  return (
    layout.includeMetadata ||
    layout.titles.typedPrefix.length > 0 ||
    layout.titles.typedSuffix.length > 0 ||
    layout.prefixBlocks !== undefined ||
    layout.suffixBlocks !== undefined ||
    !writesNothing(layout.prefixLines) ||
    !writesNothing(layout.suffixLines) ||
    layout.uppercasedWords > 0 ||
    layout.blankLineSeparator !== ''
  );
}
