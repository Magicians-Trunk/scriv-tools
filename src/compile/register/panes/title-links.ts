/** Scrivener's Document Title Links pane, and the links between documents. */
import { IN_THE_TEXT, NOT_PROVEN, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

export const titleLinks = {
  update: {
    name: 'Update titles in document links with prefix and suffix settings',
    pane: 'Document Title Links',
    at: ['CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix'],
    state: written(
      'title-links.Fixture-Title-Links',
      'It stops on a link in the same file to a title whose prefix or suffix is in a style that writes text. In plain text, and in a link to another file, it writes that text, with a warning.',
    ),
    labels: ['Update titles in document links with prefix and suffix settings'],
  },
  'prefix-only': {
    name: 'Links use title prefixes only',
    pane: 'Document Title Links',
    at: ['CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix@PrefixOnly'],
    state: written('sitting-1/links-prefix-only'),
    labels: ['Links use title prefixes only (exclude titles and suffixes)'],
  },
  'exclude-suffix': {
    name: 'Do not include title suffixes in updated links',
    pane: 'Document Title Links',
    at: ['CompileFormat/TitleLinks/UpdateLinksWithPrefixAndSuffix@ExcludeSuffix'],
    state: written('sitting-1/links-no-suffix'),
    labels: ['Do not include title suffixes in updated links'],
  },
  'override-separator': {
    name: 'Override title prefix separator in links',
    pane: 'Document Title Links',
    at: [
      'CompileFormat/TitleLinks/PrefixSeparator',
      'CompileFormat/TitleLinks/PrefixSeparator@Override',
    ],
    state: written('sitting-1/links-suffix-markers'),
    labels: ['Override title prefix separator in links', 'Prefix separator:'],
  },
  'newlines-only': {
    name: 'Only override prefixes containing return characters',
    pane: 'Document Title Links',
    at: ['CompileFormat/TitleLinks/PrefixSeparator@NewlinesOnly'],
    state: written('sitting-1/links-suffix-markers'),
    labels: ['Only override prefixes containing return characters'],
  },
  'suffix-markers': {
    name: 'Suffix enclosing markers',
    pane: 'Document Title Links',
    at: [
      'CompileFormat/TitleLinks/SuffixMarkers',
      'CompileFormat/TitleLinks/SuffixMarkers/Open',
      'CompileFormat/TitleLinks/SuffixMarkers/Close',
    ],
    state: written('sitting-1/links-suffix-markers'),
    labels: ['Suffix enclosing markers:'],
  },
  'link-to-section': {
    name: 'Document link to a compiled section',
    pane: 'Links in the text',
    state: written(
      'sitting-title-links',
      'A link to a title that Markdown does not read as a heading is plain text. The compile warns of a link that leads to no heading of its own, such as one to a title of signs alone.',
    ),
    noField: IN_THE_TEXT,
    noLabel: IN_THE_TEXT,
  },
  'link-left-out': {
    name: 'Document link to an item that the compile leaves out',
    pane: 'Links in the text',
    state: written(NOT_PROVEN),
    noField: IN_THE_TEXT,
    noLabel: IN_THE_TEXT,
  },
  'link-repeated-heading': {
    name: 'Link to a heading name that repeats',
    pane: 'Links in the text',
    state: written('sitting-anchors'),
    noField: 'The compile makes the labels.',
    noLabel: IN_THE_TEXT,
  },
} satisfies PaneEntries;
