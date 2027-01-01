/** The trials of the Document Title Links pane. */
import { link } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const LINKS = 'CompileFormat/TitleLinks';
const UPDATE = `${LINKS}/UpdateLinksWithPrefixAndSuffix`;
const CONVERT = { 'CompileSettings/ProjectSettings/Options/ConvertLinksToMMD': 'Yes' };

/** A document that links to the one after it, whose title has a prefix. */
const FIRST = { id: 'A', title: 'A', text: `see ${link('scrivlnk://B', 'B')}` };
const SECOND = { id: 'B', title: 'B', text: 'two' };
const linked = {
  items: [FIRST, SECOND],
  set: { ...CONVERT, 'CompileFormat/SectionLayouts/Layout/Titles/Prefix': 'Nr ' },
} satisfies Setup;

/** The same two documents, with the titles updated in links. */
const updated: Setup = { ...linked, set: { ...linked.set, [UPDATE]: 'Yes' } };

export const titleLinksTrials = {
  update: {
    base: {
      ...linked,
      items: [{ ...FIRST, text: link('scrivlnk://B', 'B') }, SECOND],
    },
    set: { [UPDATE]: 'Yes' },
  },
  'prefix-only': { base: updated, set: { [`${UPDATE}@PrefixOnly`]: 'Yes' } },
  'exclude-suffix': {
    base: {
      ...updated,
      set: { ...updated.set, 'CompileFormat/SectionLayouts/Layout/Titles/Suffix': ' end' },
    },
    set: { [`${UPDATE}@ExcludeSuffix`]: 'Yes' },
  },
  'suffix-markers': {
    base: {
      ...updated,
      set: { ...updated.set, 'CompileFormat/SectionLayouts/Layout/Titles/Suffix': ' end' },
    },
    set: { [`${LINKS}/SuffixMarkers/Open`]: '(', [`${LINKS}/SuffixMarkers/Close`]: ')' },
  },
  'override-separator': {
    base: updated,
    set: { [`${LINKS}/PrefixSeparator`]: ': ', [`${LINKS}/PrefixSeparator@Override`]: 'Yes' },
  },
  'newlines-only': {
    base: {
      ...updated,
      set: {
        ...updated.set,
        [`${LINKS}/PrefixSeparator`]: ': ',
        [`${LINKS}/PrefixSeparator@Override`]: 'Yes',
      },
    },
    set: { [`${LINKS}/PrefixSeparator@NewlinesOnly`]: 'Yes' },
  },
  'link-to-section': {
    base: { ...linked, items: [{ ...FIRST, text: 'see there' }, SECOND] },
    items: linked.items,
  },
  'link-left-out': {
    base: linked,
    items: [FIRST, { ...SECOND, include: false }],
  },
  'link-repeated-heading': {
    base: linked,
    items: [...linked.items, { id: 'C', title: 'B', text: `and ${link('scrivlnk://C', 'it')}` }],
  },
} satisfies PaneTrials;
