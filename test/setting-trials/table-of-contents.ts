/** The trials of the Table of Contents tab. */
import type { PaneTrials, Setup } from '../setting-trial.ts';

const TOC = 'CompileSettings/ProjectSettings/Options/Ebook/TOC';

/** A document that asks for the table of contents, under two headings. */
export const listing = {
  items: [
    { id: 'T', title: 'List', text: '<$toc>' },
    { id: 'P', type: 'Folder', title: 'P', children: [{ id: 'A', title: 'Deep' }] },
  ],
} satisfies Setup;

export const tableOfContentsTrials = {
  contents: { base: { text: 'x' }, text: '<$toc>' },
  generate: {
    base: { ...listing, set: { [`${TOC}/HTML@Generate`]: 'No' } },
    set: { [`${TOC}/HTML@Generate`]: 'Yes' },
  },
  depth: {
    base: { ...listing, set: { [`${TOC}@PandocDepth`]: '3' } },
    set: { [`${TOC}@PandocDepth`]: '1' },
  },
  flat: { base: listing, set: { [`${TOC}@FlatNCX`]: 'Yes' } },
  'bold-top-level': { base: listing, set: { [`${TOC}/HTML@BoldTopLevel`]: 'Yes' } },
  title: { base: listing, set: { [`${TOC}/HTML/Title`]: 'In this book' } },
} satisfies PaneTrials;
