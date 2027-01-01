/** The suffix of a layout where it starts with a list or a table that would join the text before it. */
import { settingStop } from './register/setting-stop.ts';
import { writesNothing } from './layout-lines.ts';
import type { SectionLayout } from './section-layout.ts';

/**
 * The layout as a section takes it, where its suffix starts with a list or a table and no paragraph
 * break. The suffix runs on into the text before it. So the first item of a list stays as it is in the
 * editor, and the rest of the list is Markdown, as Scrivener 3.5.2 writes them.
 *
 * @param layout - The section's layout.
 * @param follows - Whether the suffix follows a title or a part of the item.
 * @returns The layout, itself where nothing joins the suffix.
 * @throws {@link UnsupportedError} On a table there, and on a suffix that goes after subdocuments. No
 *   sample shows either.
 */
export function withJoinedSuffix(layout: SectionLayout, follows: boolean): SectionLayout {
  const { suffixStartsWithBlock, suffixInText, suffixAfterSubdocuments, prefixLines } = layout;
  const joins = follows || suffixAfterSubdocuments || !writesNothing(prefixLines);
  if (!suffixStartsWithBlock || !joins) {
    return layout;
  }
  if (!suffixInText || suffixAfterSubdocuments) {
    throw settingStop(
      'section-layouts/suffix-blocks',
      `a ${suffixInText ? 'list' : 'table'} at the start of the suffix of section layout "${layout.name}", with no paragraph break before it`,
      'Put an empty line at the start of the suffix',
    );
  }
  return { ...layout, ...suffixInText };
}
