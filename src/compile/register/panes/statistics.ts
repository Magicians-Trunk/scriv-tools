/** Scrivener's Statistics pane: what the word and character counts take in. */
import { NOT_PROVEN, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where the files hold what this pane sets. */
const STATISTICS = 'CompileFormat/Statistics';

export const statistics = {
  'exclude-front-matter': {
    name: 'Exclude front matter',
    pane: 'Statistics',
    at: [`${STATISTICS}/ExcludeFrontMatter`],
    state: written(NOT_PROVEN),
    labels: ['Exclude front matter', 'Word and character counts:'],
  },
  'exclude-back-matter': {
    name: 'Exclude back matter',
    pane: 'Statistics',
    at: [`${STATISTICS}/ExcludeBackMatter`],
    state: written(NOT_PROVEN),
    labels: ['Exclude back matter'],
  },
  'all-text': {
    name: 'Include all text',
    pane: 'Statistics',
    at: [`${STATISTICS}/CountAllText`],
    state: written(
      'sitting-5/plain-all',
      "The metadata block, the separators, the subtitles and Markdown's own marks count for nothing. No sample shows them.",
    ),
    labels: ['Include all text'],
  },
  'main-text': {
    name: 'Only include: Main text',
    pane: 'Statistics',
    at: [`${STATISTICS}/CountMainText`],
    state: written(
      'sitting-5/plain-main',
      'It counts from the start of the manuscript to the end of the compile group, also what comes before the group. No sample shows it with a filter.',
    ),
    labels: ['Only include:', 'Main text'],
  },
  notes: {
    name: 'Only include: Notes',
    pane: 'Statistics',
    at: [`${STATISTICS}/CountNotes`],
    state: written(NOT_PROVEN),
    labels: ['Only include:'],
  },
  synopses: {
    name: 'Only include: Synopses',
    pane: 'Statistics',
    at: [`${STATISTICS}/CountSynopses`],
    state: written(NOT_PROVEN),
    labels: ['Only include:', 'Synopses'],
  },
  footnotes: {
    name: 'Count footnotes',
    pane: 'Statistics',
    at: [`${STATISTICS}/IncludeFootnotes`],
    state: written('sitting-5/footnote-all'),
    labels: ['Count footnotes'],
  },
  annotations: {
    name: 'Count comments and annotations',
    pane: 'Statistics',
    at: [`${STATISTICS}/IncludeAnnotations`],
    state: written('sitting-5/annotation-all'),
    labels: ['Count comments and annotations'],
  },
  'no-spaces': {
    name: 'Do not count spaces in character counts',
    pane: 'Statistics',
    at: [`${STATISTICS}/SpacesExcludeWhitespace`],
    state: written(NOT_PROVEN),
    labels: ['Do not count spaces in character counts'],
  },
} satisfies PaneEntries;
