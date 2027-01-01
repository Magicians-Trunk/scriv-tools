/** Scrivener's Table of Contents tab, and the list that <$toc> writes. */
import { IN_THE_TEXT, noEffect, NOT_PROVEN, warns, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const EBOOK = 'CompileSettings/ProjectSettings/Options/Ebook';

export const tableOfContents = {
  contents: {
    name: '<$toc>',
    pane: 'Table of Contents',
    group: 'Miscellaneous',
    writes: 'Writes a table of contents in its place.',
    placeholders: ['toc'],
    state: written(
      NOT_PROVEN,
      "The list of headings in Markdown is scriv-tools' own. With other text on its line, and in Document suffix, <$toc> stays as written, and the compile says so. It stops alone in a footnote, in the metadata, and in a suffix that runs on after the subdocuments.",
    ),
    noLabel: IN_THE_TEXT,
  },
  generate: {
    name: 'Generate HTML table of contents',
    pane: 'Table of Contents',
    at: [`${EBOOK}/TOC/HTML@Generate`],
    state: written(NOT_PROVEN, 'With it off, the compile writes nothing for <$toc>.'),
    labels: ['Generate HTML table of contents'],
  },
  depth: {
    name: 'Contents Depth',
    pane: 'Table of Contents',
    at: [`${EBOOK}/TOC@PandocDepth`],
    state: written(NOT_PROVEN),
    labels: ['Contents depth:'],
  },
  title: {
    name: 'Table of contents title',
    pane: 'Table of Contents',
    at: [`${EBOOK}/TOC/HTML/Title`],
    state: warns(
      'The compile writes the list with no title. It does not warn where a heading of the same section is the title.',
    ),
    labels: ['Table of contents title:'],
  },
  flat: {
    name: 'Use flat table of contents',
    pane: 'Table of Contents',
    at: [`${EBOOK}/TOC@FlatNCX`],
    state: written(NOT_PROVEN),
    labels: ['Use flat table of contents'],
  },
  'bold-top-level': {
    name: 'Bold top-level items',
    pane: 'Table of Contents',
    at: [`${EBOOK}/TOC/HTML@BoldTopLevel`],
    state: written(NOT_PROVEN),
    labels: ['Bold top-level items'],
  },
  center: {
    name: 'Center body text of HTML table of contents',
    pane: 'Table of Contents tab',
    unread: [`${EBOOK}/TOC/HTML@Center`, `${EBOOK}/TOC@Center`],
    state: noEffect('Only ebooks read it.'),
    labels: ['Center body text of HTML table of contents'],
  },
  landmarks: {
    name: 'Omit "landmark" guides',
    pane: 'Table of Contents tab',
    unread: [
      `${EBOOK}/OmitEpub3Landmarks`,
      `${EBOOK}/TOC@OmitEpub3Landmarks`,
      `${EBOOK}/TOC/HTML@OmitEpub3Landmarks`,
    ],
    state: noEffect('Only ebooks read it.'),
    labels: ['Omit "landmark" guides'],
  },
} satisfies PaneEntries;
