/** The trials of the Statistics pane. */
import { annotation, footnote } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';
import { MATTER, matter } from './contents.ts';

const STATISTICS = 'CompileFormat/Statistics';

/** A document that asks for the count of its words. */
const counted: Setup = { text: '<$wc>' };

/** The same document, with a folder beside the Draft as its front matter. */
const withFront: Setup = {
  ...counted,
  ...matter,
  set: { [`${MATTER}/DefaultFrontMatter`]: 'FM', [`${MATTER}/DefaultFrontMatter@Add`]: 'Yes' },
};

/** The same document, with the folder as its back matter. */
const withBack: Setup = {
  ...counted,
  ...matter,
  set: {
    [`${MATTER}/DefaultFrontMatter`]: '',
    [`${MATTER}/DefaultBackMatter`]: 'FM',
    [`${MATTER}/DefaultBackMatter@Add`]: 'Yes',
  },
};

/** The same document, with notes and a synopsis that its layout writes. */
const withFields: Setup = {
  ...counted,
  item: { notes: 'two notes', synopsis: 'the short synopsis' },
  format: ({ sectionLayouts }) => {
    for (const layout of sectionLayouts) {
      layout.include = { titles: true, text: true, notes: true, synopses: true };
    }
  },
};

export const statisticsTrials = {
  'exclude-front-matter': { base: withFront, set: { [`${STATISTICS}/ExcludeFrontMatter`]: 'No' } },
  'exclude-back-matter': { base: withBack, set: { [`${STATISTICS}/ExcludeBackMatter`]: 'No' } },
  'all-text': { base: counted, set: { [`${STATISTICS}/CountAllText`]: 'Yes' } },
  'main-text': { base: counted, set: { [`${STATISTICS}/CountMainText`]: 'No' } },
  notes: { base: withFields, set: { [`${STATISTICS}/CountNotes`]: 'Yes' } },
  synopses: { base: withFields, set: { [`${STATISTICS}/CountSynopses`]: 'Yes' } },
  footnotes: {
    base: { text: `<$wc> ${footnote('a note')}` },
    set: { [`${STATISTICS}/IncludeFootnotes`]: 'Yes' },
  },
  annotations: {
    base: { text: `<$wc> ${annotation('a remark')}` },
    set: { [`${STATISTICS}/IncludeAnnotations`]: 'Yes' },
  },
  'no-spaces': {
    base: { text: '<$cc> two words' },
    set: { [`${STATISTICS}/SpacesExcludeWhitespace`]: 'Yes' },
  },
} satisfies PaneTrials;
