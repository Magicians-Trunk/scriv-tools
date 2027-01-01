/** What only a plain text compile reads: Scrivener's Markup pane, and Text Layout for that file type. */
import { noEffect } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const PLAIN_TEXT = 'CompileFormat/PlainText';
const TEXT_LAYOUT = 'CompileFormat/Layout';

export const plainText = {
  'external-links': {
    name: 'External link prefix and suffix',
    pane: 'Markup',
    unread: [`${PLAIN_TEXT}/ExternalLinkPrefix`, `${PLAIN_TEXT}/ExternalLinkSuffix`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['External link prefix and suffix:'],
  },
  'internal-links': {
    name: 'Internal link prefix and suffix',
    pane: 'Markup',
    unread: [`${PLAIN_TEXT}/InternalLinkPrefix`, `${PLAIN_TEXT}/InternalLinkSuffix`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Internal link prefix and suffix:'],
  },
  italics: {
    name: 'Enclosing markers for unstyled italics',
    pane: 'Markup',
    unread: [`${PLAIN_TEXT}/ItalicPrefix`, `${PLAIN_TEXT}/ItalicSuffix`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Enclosing markers for unstyled italics:'],
  },
  'image-text': {
    name: 'Replace images with text',
    pane: 'Markup',
    unread: [`${PLAIN_TEXT}/ImageString`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Replace images with text:'],
  },
  'export-images': {
    name: 'Export images',
    pane: 'Markup',
    unread: [`${PLAIN_TEXT}/ExportImages`, `${PLAIN_TEXT}/ImageString@ExportImages`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Export images'],
  },
  'document-prefix': {
    name: 'Document prefix',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/DocumentPrefix`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Document prefix:'],
  },
  'xml-friendly': {
    name: 'Make text XML friendly',
    pane: 'Transformations',
    unread: [`${PLAIN_TEXT}/XMLFriendly`],
    state: noEffect('Only Plain Text (.txt) reads it, and the compile writes Markdown only.'),
    labels: ['Make text XML friendly'],
  },
  extension: {
    name: 'Extension',
    pane: 'Plain Text',
    at: [`${PLAIN_TEXT}/Extension`],
    state: noEffect('It names the file.'),
    labels: ['Extension:'],
  },
} satisfies PaneEntries;
