/** The trials of the placeholders of images, documents and pages. */
import { link, table } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

/** An image in the binder. */
const image = {
  topLevel: [
    { id: 'PIC', type: 'Other', title: 'Pic', file: { extension: 'png', content: 'bytes' } },
    { id: 'ASIDE', title: 'Aside', text: 'brought in' },
  ],
} satisfies Setup;

export const placeholdersPagesTrials = {
  'image-in-binder': { ...image, text: '<$img:Pic>' },
  'image-on-disk': { files: { 'own.png': 'bytes' }, text: '<$img:Fixture.scriv/own.png>' },
  'image-size': { ...image, text: '<$img:Pic;w=10;h=10>' },
  'image-ebook-size': { base: { ...image, text: '<$img:Pic>' }, text: '<$img:Pic;ebook=50%>' },
  'include-linked': { ...image, text: link('scrivlnk://ASIDE', '<$include>') },
  'include-named': { ...image, text: '<$include:Aside>' },
  'include-outside-text': {
    ...image,
    item: { section: 'T-HEADING' },
    format: ({ sectionLayouts }) => {
      const heading = sectionLayouts.find(({ id }) => id === 'L-HEADING')!;
      heading.titles = { prefix: { text: '<$include:Aside> ' } };
    },
  },
  'include-file': {
    files: { 'aside.txt': 'from a file' },
    text: '<$include:Fixture.scriv/aside.txt>',
  },
  'blank-page': { text: 'a<$BLANK_PAGE>' },
  'page-restart': { text: '<$p-r> <$P-R>', asWritten: ['<$p>'] },
  'page-group': {
    text: '<$pageGroupTitle> <$pageGroupParentTitle>',
    asWritten: ['<$sectiontitle>', '<$sectionparenttitle>'],
  },
  'include-placeholder-name': {
    ...image,
    base: { item: { synopsis: 'Aside' } },
    text: '<$include:<$synopsis>>',
    asWritten: ['<$include:Aside>'],
  },
  'include-table-row': {
    topLevel: [
      { id: 'ASIDE', title: 'Aside', text: table([[{ text: 'x' }, { text: 'rest of the row' }]]) },
    ],
    text: `a ${link('scrivlnk://ASIDE', '<$include>')}`,
  },
  'include-file-notes': {
    files: { 'aside.rtf': String.raw`{\rtf1\ansi from a file{\footnote a note}}` },
    text: '<$include:Fixture.scriv/aside.rtf>',
  },
  'include-linked-file': {
    files: { 'aside.txt': 'from a file' },
    text: link('Fixture.scriv/aside.txt', '<$include>'),
    asWritten: ['<$include>'],
  },
  'ebook-start': { text: 'a<$ebook_start>' },
  unlisted: {
    text: '<$draftTitle> <$abbreviated_projecttitle> <$abbreviated_projectname> <$abbreviated_title>',
    set: { 'CompileSettings/ProjectSettings/MetaData/ProjectAbbreviatedTitle': 'Fix' },
  },
} satisfies PaneTrials;
