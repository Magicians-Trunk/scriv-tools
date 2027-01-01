/** A fix in words, with the section of Scrivener's manual that covers it. */

/**
 * The sections of Scrivener's manual that a fix cites, as `L&L manual <number>, <title>`, from the
 * macOS edition.
 */
const MANUAL = {
  'project-replacements': 'L&L manual 23.4.4, Project Replacements',
  'replacement-order': 'L&L manual 23.4.4, Modifying Replacement Order',
  'disable-replacement': 'L&L manual 23.4.4, Removing and Disabling Replacements',
  'style-options': 'L&L manual 24.5.3, Compile Style Options',
  'common-settings': 'L&L manual 23.4.3, Common Settings',
  'placeholder-tags': 'L&L manual 10.1.4, Combining Links with Placeholders',
  transformations: 'L&L manual 24.13, Transformations',
  'section-layouts': 'L&L manual 24.2, Section Layouts',
  'assigning-layouts': 'L&L manual 23.3.3, Assigning Section Layouts',
  'content-columns': 'L&L manual 24.2.1, Layout Content Columns',
  'global-layout-options': 'L&L manual 24.2.2, Global Section Layout Options',
  'title-options': 'L&L manual 24.2.4, Title Options',
  'metadata-pane': 'L&L manual 24.11, Metadata',
  'metadata-rows': 'L&L manual 23.4.2, Fountain and Markdown-based Metadata',
  'author-information': 'L&L manual 23.4.2, Book and Author Information',
  'new-pages': 'L&L manual 24.2.5, New Pages',
  'override-formatting': 'L&L manual 24.2.3, Override Text and Notes Formatting',
  'separator-settings': 'L&L manual 24.4.2, Separator Settings',
  processing: 'L&L manual 24.22, Processing',
  'separator-types': 'L&L manual 24.4.1, Separator Types',
  'text-layout': 'L&L manual 24.6, Text Layout',
  contents: 'L&L manual 23.4.1, Contents Tab',
  filtering: 'L&L manual 23.4.1, Filtering',
} as const;

/** A fix, as the sentence that ends a reason, with the section of the manual that covers it. */
export const withFix = (text: string, section: keyof typeof MANUAL) =>
  `${text} (${MANUAL[section]}).`;
