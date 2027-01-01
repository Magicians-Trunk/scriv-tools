/** Scrivener's Text Layout pane. */
import { noEffect, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const TEXT_LAYOUT = 'CompileFormat/Layout';

export const textLayout = {
  'document-suffix': {
    name: 'Document suffix',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/DocumentSuffix`],
    state: written('pandoc-syntax'),
    labels: ['Document suffix:'],
  },
  'before-back-matter': {
    name: 'Before back matter',
    pane: 'Text Layout',
    unread: [`${TEXT_LAYOUT}/DocumentSuffix@BeforeBackMatter`, `${TEXT_LAYOUT}/BeforeBackMatter`],
    state: noEffect('Scrivener does not offer it for Markdown.'),
    labels: ['Before back matter'],
  },
  hyphenation: {
    name: 'Use hyphenation (Hyphenate)',
    pane: 'Text Layout',
    unread: [`${TEXT_LAYOUT}/Hyphenate`],
    state: noEffect('Markdown has no line layout.'),
    labels: ['Use hyphenation'],
  },
  'blank-lines-across-pages': {
    name: 'Empty Lines Across Page Breaks (BlankLineSeparator)',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/BlankLineSeparator`, `${TEXT_LAYOUT}/BlankLineSeparator@State`],
    state: noEffect('Only print and PDF have page breaks to cross.'),
    labels: [
      'Replace empty line separators that fall across pages',
      'Separator to use at page top or bottom:',
      'Draw dividers for:',
    ],
  },
  widows: {
    name: 'Avoid widows and orphans',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/WidowAndOrphanControl`],
    state: noEffect('Markdown has no pages.'),
    labels: ['Avoid widows and orphans'],
  },
  columns: {
    name: 'Use columns, number of columns, space between columns, start columns',
    pane: 'Text Layout',
    unread: ['CompileFormat/RTF/Columns@HasColumns'],
    state: noEffect('Only word processor files have columns.'),
    labels: ['Use columns', 'Number of columns:', 'Start columns:', 'Space between columns:'],
  },
  'ebook-indents': {
    name: 'First line indent removal for ebooks',
    pane: 'Text Layout',
    at: ['CompileFormat/EBookSettings/HeadIndents/**'],
    unread: ['CompileFormat/EBookSettings/HeadIndents/FlattenFirst'],
    state: noEffect('Only ebooks read it.'),
    labels: [
      'Remove first line indents:',
      'Do not change',
      'Remove from first paragraph',
      'Remove from first paragraph and after empty lines',
      'Remove from all paragraphs following other elements',
      'From first regular paragraph in each chapter',
      'From paragraphs after headings',
      'From paragraphs after separators',
      'From paragraphs after blank lines',
      'From all paragraphs following other elements',
    ],
  },
  'dual-dialogue': {
    name: 'Convert Preserve Formatting blocks to dual dialogue tables',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/Scriptwriting/PFAsDualDialogue`],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Convert Preserve Formatting blocks to dual dialogue tables'],
  },
  'more-and-continued': {
    name: "Fix script elements that flow across pages, (MORE) and (CONT'D), element names",
    pane: 'Text Layout',
    at: [
      `${TEXT_LAYOUT}/Scriptwriting/MoreAndContd/**`,
      `${TEXT_LAYOUT}/Scriptwriting/Elements/**`,
    ],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Fix script elements that flow across pages', 'Element names:'],
  },
  'split-sentences': {
    name: 'Avoid splitting sentences across pages',
    pane: 'Text Layout',
    at: [`${TEXT_LAYOUT}/Scriptwriting/AvoidSplitSentences`],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Avoid splitting sentences across pages'],
  },
  'dialogue-on-one-line': {
    name: 'Character & dialogue appear on same line',
    pane: 'Text Layout',
    unread: [
      `${TEXT_LAYOUT}/Scriptwriting/CharacterAndDialogueOnSameLine`,
      `${TEXT_LAYOUT}/Scriptwriting/Elements/CharacterAndDialogueOnSameLine`,
    ],
    state: noEffect('Only print and PDF read it.'),
    labels: ['Character & dialogue appear on same line', 'Character:', 'Dialogue:'],
  },
} satisfies PaneEntries;
