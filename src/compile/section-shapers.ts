/** The marks of the settings that shape the parts of a section, in a compile that keeps them. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { binderTitle } from '../project/project.ts';
import type { HeadingPart } from '../rtf/bound-marks.ts';
import type { Shaper } from '../rtf/shaper.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { SPACING_ON } from '../document/paragraph-spacing.ts';
import type { SectionLayout } from './section-layout.ts';
import { shapedBy } from './shapers.ts';
import { titleShapers } from './title-shapers.ts';

/** A part of an item that a layout can write, as its setting names it. */
type ItemPart = 'metadata' | 'synopsis' | 'notes' | 'text';

/**
 * What marks each part of a section with the settings that shaped it. In a compile that keeps no
 * shapers, each gives its text back as it is.
 *
 * @param input - The compile.
 * @param layout - The section's layout.
 * @param item - The item of the section.
 */
export function sectionShapers(
  { keepsShapers, format }: Pick<CompileInput, 'keepsShapers' | 'format'>,
  layout: SectionLayout,
  item: BinderItem,
) {
  const { id, styles } = layout;
  const marked = (content: BoundText, shapers: () => Shaper[], isAround = false) =>
    keepsShapers && content.text !== '' ? shapedBy(content, shapers(), isAround) : content;
  return {
    /** The layout's own prefix or suffix. */
    own: (content: BoundText, part: 'prefix' | 'suffix') =>
      marked(content, () => [{ layout: id, settings: [`section-layouts/${part}`] }]),
    /** A part of the title line. A title stands in for the item's own where it has none. */
    title: (content: BoundText, part: HeadingPart['part']) =>
      marked(content, () => [
        ...titleShapers(layout, part, format),
        ...(part === 'title' && binderTitle(item) === undefined
          ? [{ settings: ['section-layouts/placeholder-titles' as const] }]
          : []),
      ]),
    /** The hashes of a heading, and those that close it. */
    hashes: (text: string) => ({
      opening: marked(BoundText.of(text), () => [
        { layout: id, settings: ['section-layouts/hash-count'] },
      ]),
      again: marked(BoundText.of(text), () => [{ settings: ['section-layouts/closing-hashes'] }]),
    }),
    /** The empty lines round the title line, which paragraph spacing makes. */
    spacing: (text: string) => marked(BoundText.of(text), () => [SPACING_ON]),
    /** A part of the item that the layout includes. */
    part: (content: BoundText, part: ItemPart) =>
      marked(content, () => [{ layout: id, settings: [`section-layouts/${part}`] }], true),
    /** A subtitle that the format writes over a part. */
    subtitle: (content: BoundText) =>
      marked(content, () => [
        { settings: ['section-layouts/subtitles'] },
        ...(format.paragraphSpacing && layout.subtitleSpacing ? [SPACING_ON] : []),
        ...(styles.subtitles
          ? [{ layout: id, settings: ['section-layouts/subtitles-style' as const] }]
          : []),
      ]),
  };
}
