/** The trials of the placeholders of the project and the clock. */
import type { PaneTrials, Setup } from '../setting-trial.ts';

const inGroup: Setup = { options: { group: { kind: 'container', id: 'PART' } } };

/** The usual folder with one document that holds `text`, and a document after it. */
const grouped = (text: string): Setup => ({
  items: [
    { id: 'PART', type: 'Folder', title: 'Part', children: [{ id: 'A', title: 'A', text }] },
    { id: 'B', title: 'B', text: 'two' },
  ],
});

/** A document that asks for a count, after `words` words of four letters and a space each. */
const counting = (placeholder: string, words: number): Setup => ({
  text: `${'word '.repeat(words)}${placeholder}`,
});

export const placeholdersProjectTrials = {
  // With the placeholder itself, each document has 81, 301 or 601 words, or five characters a word
  // and those of the placeholder.
  wc50: counting('<$wc50>', 80),
  wc500: counting('<$wc500>', 300),
  wc1000: counting('<$wc1000>', 600),
  cc50: counting('<$cc50>', 26),
  cc500: counting('<$cc500>', 60),
  cc1000: counting('<$cc1000>', 120),
  'draft-target': {
    base: { text: '<$draftTarget>' },
    scrivx: ({ targets }) => void (targets.draft.count = 50_000),
  },
  'session-target': {
    base: { text: '<$sessionTarget>' },
    scrivx: ({ targets }) => void (targets.session.count = 750),
  },
  language: {
    base: {
      text: '<$longdate>',
      set: { 'CompileFormat/SectionLayouts/Layout/Include@MetaData': 'Yes' },
      scrivx: (scrivx) => void (scrivx.customFields = []),
    },
    options: { language: 'fr-FR' },
  },
  // Node has dates in every language of the list, so this is one that nothing has dates in.
  'dates-language': { base: { text: '<$longdate>' }, options: { language: 'tlh' } },
  'number-words-language': { base: { text: '<$w>' }, options: { language: 'eu-ES' } },
  'count-unsettled': {
    text: '<$cc>',
    set: { 'CompileFormat/Statistics/SpacesExcludeWhitespace': 'Yes' },
  },
  template: { text: '<$template_firstName>', asWritten: ['<$template_firstName>'] },
  'today-pattern': { text: '<$date:yyyy>' },
  'compile-group-other': { base: grouped('<$compilegroup>'), ...inGroup },
  'document-count-in-group': { base: grouped('<$doccount>'), ...inGroup },
} satisfies PaneTrials;
