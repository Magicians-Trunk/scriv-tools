/** Changes to a compile format's options for all layouts, and for links to titles. */
import { statisticsOf } from './design-options.ts';
import type { FormatDesign } from './format-design.ts';
import type { Statistics } from './output-settings.ts';
import type { Scrformat } from './scrformat.ts';

/** The settings that a change gives. */
const given = (asked: object) =>
  Object.fromEntries(Object.entries(asked).filter(([, value]) => value !== undefined));

/** Sets what changed of the options that the gear button of the Section Layouts pane holds. */
export function setFormattingOptions(model: Scrformat, changed: Partial<FormatDesign>): void {
  const { notesBeforeText, includeSubtitles, placeholderTitles, plainPlaceholderTitles } = changed;
  const asked = { notesBeforeText, includeSubtitles, placeholderTitles, plainPlaceholderTitles };
  const set = given(asked);
  if (Object.keys(set).length > 0) {
    model.formattingOptions = {
      notesBeforeText: true,
      includeSubtitles: false,
      ...model.formattingOptions,
      ...set,
    };
  }
}

/** Sets what changed of the Document Title Links pane. */
export function setTitleLinks(model: Scrformat, changed: Partial<FormatDesign>): void {
  const links = model.titleLinks;
  const update = {
    update: changed.updateTitleLinks,
    prefixOnly: changed.titleLinksPrefixOnly,
    excludeSuffix: changed.titleLinksExcludeSuffix,
  };
  const separator = {
    override: changed.titleLinksOverrideSeparator,
    text: changed.titleLinksSeparator,
    newlinesOnly: changed.titleLinksNewlinesOnly,
  };
  const markers = given({
    open: changed.titleLinksSuffixOpen,
    close: changed.titleLinksSuffixClose,
  });
  const updates = given(update);
  const separates = given(separator);
  if (Object.keys(updates).length > 0) {
    model.titleLinks = {
      ...model.titleLinks,
      updateLinksWithPrefixAndSuffix: {
        update: false,
        ...links?.updateLinksWithPrefixAndSuffix,
        ...updates,
      },
    };
  }
  if (Object.keys(separates).length > 0) {
    model.titleLinks = {
      ...model.titleLinks,
      prefixSeparator: { text: '', ...links?.prefixSeparator, ...separates },
    };
  }
  if (Object.keys(markers).length > 0) {
    model.titleLinks = {
      ...model.titleLinks,
      suffixMarkers: { ...links?.suffixMarkers, ...markers },
    };
  }
}

/** The settings of the Statistics pane, each a key of a design. */
const COUNTED = [
  'countAllText',
  'countNotes',
  'countFootnotes',
  'countSynopses',
  'countAnnotations',
  'countWithoutSpaces',
] as const satisfies (keyof FormatDesign)[];

/** The settings of the Statistics pane that a design has, each by its name in the format's model. */
const COUNTS = {
  countAllText: 'countAllText',
  countNotes: 'countNotes',
  countFootnotes: 'includeFootnotes',
  countSynopses: 'countSynopses',
  countAnnotations: 'includeAnnotations',
  countWithoutSpaces: 'spacesExcludeWhitespace',
} as const satisfies Record<(typeof COUNTED)[number], keyof Statistics>;

/**
 * Sets what the counts take in, in the format's Statistics settings. Scrivener leaves one that is
 * off out of the file. The compile counts nothing in a format with none.
 */
export function setStatistics(model: Scrformat, changed: Partial<FormatDesign>) {
  for (const key of COUNTED) {
    const counts = changed[key];
    if (counts === undefined) {
      continue;
    }
    const statistics = statisticsOf(model);
    if (counts) {
      statistics[COUNTS[key]] = true;
    } else {
      delete statistics[COUNTS[key]];
    }
  }
}
