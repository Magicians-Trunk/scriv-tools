/** The file types that a format compiles to. */
import { noEffect, NOT_PROVEN, stops, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

export const fileTypes = {
  markdown: {
    name: 'MultiMarkdown (.md)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written('basic'),
    labels: ['Compile for:', 'MMD'],
  },
  'plain-text': {
    name: 'Plain Text (.txt)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: stops('The compile writes Markdown only.'),
    noField: 'The compile writes Markdown only.',
    labels: ['Compile for:', 'TXT'],
  },
  'mmd-latex': {
    name: 'MultiMarkdown > LaTeX (.tex)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'MMD (LaTeX)'],
  },
  'mmd-html': {
    name: 'MultiMarkdown > Web Page (.html)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'MMD (HTML)'],
  },
  'mmd-odt': {
    name: 'MultiMarkdown > OpenOffice (.odt)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'MMD (ODT)'],
  },
  'mmd-odf': {
    name: 'MultiMarkdown > Flat XML (.fodt)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'MMD (FODT)'],
  },
  'mmd-pdf': {
    name: 'MultiMarkdown > PDF',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'MMD (PDF)'],
  },
  'pandoc-docx': {
    name: 'Pandoc > Microsoft Word (.docx)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'Pandoc (DOCX)'],
  },
  'pandoc-docbook': {
    name: 'Pandoc (DocBook)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'Pandoc (DocBook)'],
  },
  'pandoc-epub': {
    name: 'Pandoc (ePub)',
    pane: 'Supported File Types',
    at: ['CompileFormat/SupportedTypes/Type'],
    state: written(NOT_PROVEN, 'The compile writes the Markdown, and another tool makes the file.'),
    labels: ['Compile for:', 'Pandoc (ePub)'],
  },
  scripts: {
    name: 'Final Draft (.fdx) and Fountain (.fountain) types, with First document is title page',
    pane: 'Compile for',
    state: noEffect(
      'They are formats for scripts, with no Markdown. The compile stops on a format that has no Markdown.',
    ),
    labels: ['Compile for:', 'FDX', 'Fountain', 'First document is title page'],
  },
  'other-types': {
    name: 'Print, PDF, RTF, Word, OpenOffice, web page and ePub types',
    pane: 'Compile for',
    state: noEffect(
      'They are formats for print and other outputs, with no Markdown. The compile stops on a format that has no Markdown.',
    ),
    labels: ['Compile for:', 'Print', 'PDF', 'RTF', 'RTFD', 'DOC', 'DOCX', 'ODT', 'HTML', 'ePub'],
  },
  'format-name': {
    name: 'Name of the format',
    pane: 'Compile formats',
    at: ['CompileFormat@Name', 'CompileFormat@ID'],
    state: noEffect('It names the format.'),
    labels: ['Format Name:'],
  },
} satisfies PaneEntries;
