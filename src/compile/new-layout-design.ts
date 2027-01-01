/** The design of a new layout, of a copy of one, and of a new style. */
import { randomIds } from '../project/project-ids.ts';
import type { IdSource } from '../project/project-ids.ts';
import { NORMAL_CASE } from './format-design.ts';
import { NO_SEPARATOR } from './design-choices.ts';
import type { LayoutDesign, StyleDesign } from './format-design.ts';
import type { StyleType } from '../project/project-styles.ts';
import type { PartStylesDesign } from './layout-part-style.ts';

/** No style on any part. */
const NO_STYLES: PartStylesDesign = {
  title: '',
  titlePrefix: '',
  titleSuffix: '',
  metadata: '',
  synopsis: '',
  notes: '',
  text: '',
  subtitles: '',
};

/**
 * A new layout's design: the title and text, with the format's separators.
 *
 * @param name - The layout's name.
 * @param ids - Where its ID comes from. A random one by default.
 */
export function newLayoutDesign(name: string, ids: IdSource = randomIds): LayoutDesign {
  return {
    id: ids(`layout ${name}`),
    name,
    titles: true,
    metadata: false,
    synopsis: false,
    text: true,
    notes: false,
    titlePrefix: '',
    titleSuffix: '',
    prefixInsideHashes: true,
    suffixInsideHashes: true,
    titleCase: NORMAL_CASE,
    prefixCase: NORMAL_CASE,
    suffixCase: NORMAL_CASE,
    runIn: false,
    prefix: '',
    prefixAfterTitle: false,
    suffix: '',
    suffixAfterSubdocuments: false,
    hideInContents: false,
    uppercasedWords: 0,
    pagePadding: 0,
    blankLine: '',
    ignoreStyledBlankLines: true,
    ownSeparators: false,
    separatorBefore: 'Single',
    separatorBeforeText: '',
    separatorBetween: 'Single',
    separatorBetweenText: '',
    separatorAfter: NO_SEPARATOR,
    separatorAfterText: '',
    overrideFormatting: false,
    partStyles: { ...NO_STYLES },
    characterStyles: { ...NO_STYLES },
  };
}

/** A copy of a layout, under a new name. It names the layout, whose lists, tables and styles it takes. */
export const duplicateLayoutDesign = (
  layout: LayoutDesign,
  ids: IdSource = randomIds,
): LayoutDesign => ({
  ...layout,
  id: ids(`layout ${layout.name} copy`),
  name: `${layout.name} copy`,
  copyOf: layout.id,
});

/**
 * A new style's design, which writes nothing around its text until a change sets it.
 *
 * @param name - The style's name.
 * @param type - Its type.
 * @param ids - Where its ID comes from. A random one by default.
 */
export function newStyleDesign(
  name: string,
  type: StyleType,
  ids: IdSource = randomIds,
): StyleDesign {
  return {
    id: ids(`format style ${name}`),
    name,
    type,
    prefix: '',
    suffix: '',
    paraPrefix: '',
    deleteText: false,
    rawMarkup: false,
  };
}
