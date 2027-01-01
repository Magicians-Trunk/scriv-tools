/** The trials of the text of a document. */
import {
  annotation,
  footnote,
  LINE,
  link,
  LIST,
  listItem,
  PARA,
  PLAIN,
  preserved,
  struck,
  table,
} from '../rtf-builder.ts';
import { STYLES } from '../fixture.ts';
import type { FixtureStyle } from '../fixture.ts';
import { PICTURE, pictureAt } from '../setting-trial.ts';
import type { PaneTrials, Setup, Trial } from '../setting-trial.ts';

const OPTIONS = 'CompileSettings/ProjectSettings/Options';
const CONVERT = `${OPTIONS}/ConvertRichTextToMMD`;
const TABLES = `${OPTIONS}/ConvertTablesAndListToMMD`;

/** A document whose rich text the compile converts. */
const converting = (text: string): Trial => ({ base: { text }, set: { [CONVERT]: 'Yes' } });

/** A list of one item. */
const ITEM = `${LIST}${listItem(1, 0, '-', 'item')}${PLAIN}`;

/** A list style with one level. */
const LISTED = {
  name: 'Listed',
  id: 'S-LISTED',
  type: 'Para',
  lists: ['{disc}'],
} satisfies FixtureStyle;

/** A table of two rows. */
const rows = (text: string) =>
  table([
    [{ text: 'a' }, { text: 'b' }],
    [{ text }, { text: 'd' }],
  ]);

/** A table whose first cell holds a table. */
const NESTED_TABLE = rows(
  String.raw`c${PARA}\pard\intbl\itap2 in\nestcell \nestrow \pard\intbl\itap1 `,
);

/** An image in the binder. */
const image = {
  topLevel: [
    { id: 'PIC', type: 'Other', title: 'Pic', file: { extension: 'png', content: 'bytes' } },
  ],
} satisfies Setup;

/** A document with a linked footnote on the mark `*`. */
const note = {
  text: `word${link('scrivcmt://N', '*')}`,
  item: { comment: { id: 'N', text: 'note', footnote: true } },
} satisfies Setup;

/** A project's preferences with Use footnote marker on or off. */
const marker = (on: 'Yes' | 'No') => ({
  'Settings/projectpreferences.xml': `<?xml version="1.0" encoding="UTF-8"?>
<ProjectPreferences Version="1.0"><FootnoteMarker UseMarker="${on}">*</FootnoteMarker></ProjectPreferences>`,
});

export const textToMarkdownTrials = {
  'bold-and-italic': converting(String.raw`a {\b loud} word`),
  strikethrough: converting(`a ${struck('gone')} word`),
  'superscript-subscript': converting(String.raw`a {\super 2} word`),
  underline: converting(
    `${String.raw`a {\ul under} `}${link('https://a.test', String.raw`{\ul site}`)}`,
  ),
  'header-level': converting('<$Scr_H::2>A heading<!$Scr_H::2>'),
  escape: {
    base: { text: 'a [b] c', set: { [CONVERT]: 'Yes', [`${CONVERT}@DoNotEscape`]: 'Yes' } },
    set: { [`${CONVERT}@DoNotEscape`]: 'No' },
  },
  'escape-line-start': {
    base: { text: '# of days', set: { [CONVERT]: 'Yes', [`${CONVERT}@DoNotEscape`]: 'Yes' } },
    set: { [`${CONVERT}@DoNotEscape`]: 'No' },
  },
  'preserve-as-raw': {
    base: { text: preserved('a *b* c'), set: { [CONVERT]: 'Yes' } },
    set: { [`${OPTIONS}/TreatPFAsRawMarkup`]: 'Yes' },
  },
  preserved: { base: { text: 'a' }, text: `a ${preserved('kept')}` },
  'other-formatting': { base: { text: 'a word' }, text: String.raw`a {\cf1\f1\fs40 word}` },
  'other-scripts': { base: { text: 'a' }, text: String.raw`a \uc0\u1513 \u12354 ` },
  'blank-line': converting(`one${PARA}two`),
  'split-markup': {
    base: {
      text: `| a | b |${PARA}| - | - |${PARA}| 1 | 2 |`,
      set: { [CONVERT]: 'No', [`${CONVERT}@DoNotEscape`]: 'Yes' },
    },
    set: { [CONVERT]: 'Yes' },
  },
  lists: { base: { text: ITEM, set: { [TABLES]: 'No' } }, set: { [TABLES]: 'Yes' } },
  'list-item-breaks': {
    base: { text: ITEM },
    text: `${LIST}${listItem(1, 0, '-', `item${LINE}more`)}${PLAIN}`,
  },
  'inner-list-item': {
    base: { text: ITEM, item: { styles: [LISTED.id] }, styles: [LISTED] },
    text: `${LIST}${listItem(1, 0, '-', 'item')}<$Scr_Ps::0>${listItem(1, 1, '-', 'inner')}<!$Scr_Ps::0>${PLAIN}`,
  },
  tables: { base: { text: 'a' }, text: rows('c') },
  'tables-unconverted': { base: { text: rows('c') }, set: { [TABLES]: 'No' } },
  'cell-alignment': {
    base: { text: table([[{ text: 'a' }], [{ text: 'b' }]]) },
    text: table([[{ text: 'a', align: 'qr' }], [{ text: 'b' }]]),
  },
  'merged-cells': {
    base: { text: rows('c') },
    text: table([
      [{ text: 'a', merge: 'first' }, { merge: 'rest' }],
      [{ text: 'c' }, { text: 'd' }],
    ]),
  },
  'nested-tables': { base: { text: rows('c') }, text: NESTED_TABLE },
  'cell-styles': {
    base: { text: rows('c') },
    item: { styles: ['S-MARKED'] },
    text: rows('<$Scr_Ps::0>c<!$Scr_Ps::0>'),
  },
  'nested-lists-unconverted': {
    base: { text: 'a', set: { [TABLES]: 'No' } },
    text: `${LIST}${listItem(1, 1, '-', 'item')}${PLAIN}`,
  },
  'cell-bar': { base: { text: rows('c') }, text: rows('c | e') },
  'embedded-image': { base: { text: 'a ' }, text: `a ${PICTURE}` },
  'image-size': { base: { text: PICTURE }, text: pictureAt(2) },
  'linked-image': {
    base: { text: 'a', files: { 'own.png': 'bytes' } },
    text: String.raw`a \{$SCRImageLink[w:1;h:1]=Fixture.scriv/own.png\}`,
  },
  'binder-image': { base: { ...image, text: 'a' }, text: 'a <$img:Pic>' },
  'image-link-in-syntax': {
    base: { ...image, text: '![alt](here)' },
    text: `![alt](${link('scrivlnk://PIC', 'here')})`,
  },
  'image-caption': { base: { text: pictureAt(8) }, text: `${pictureAt(8)} "A caption"` },
  'image-caption-as-text': {
    base: { text: pictureAt(8), item: { styles: [STYLES.blockQuote] } },
    text: `${pictureAt(8)}${PARA}<$Scr_Ps::0>[A caption]<!$Scr_Ps::0>`,
  },
  'inline-footnotes': { base: { text: 'a' }, text: `a${footnote('note')}` },
  'linked-footnotes': { base: { text: 'word*' }, ...note },
  'referenced-footnotes': {
    base: { text: `a${footnote('[R]')} b${footnote('other')}` },
    text: `a${footnote('[R]')} b${footnote('[R] other')}`,
  },
  'repeated-reference': {
    base: { text: `a${footnote('[R]')} b${footnote('[R] other')}` },
    text: `a${footnote('[R]')} b${footnote('[R] other')} c${footnote('[R] more')}`,
  },
  'footnote-marker': { base: { ...note, files: marker('No') }, files: marker('Yes') },
  annotations: { base: { text: 'a ' }, text: `a ${annotation('remark')}` },
  comments: {
    base: { text: 'word' },
    text: link('scrivcmt://N', 'word'),
    item: { comment: { id: 'N', text: 'remark' } },
  },
  links: {
    base: { text: link('https://a.test', 'site') },
    set: { [`${OPTIONS}/ConvertLinksToMMD`]: 'Yes' },
  },
  'remove-links': {
    base: {
      text: link('https://a.test', 'site'),
      set: { [`${OPTIONS}/ConvertLinksToMMD`]: 'Yes' },
    },
    set: { [`${OPTIONS}/RemoveHyperlinks`]: 'Yes' },
  },
  'script-elements': {
    set: {
      'CompileFormat/Transformations/PlainTextConversion@State': 'On',
      'CompileFormat/Transformations/PlainTextConversion': 'All',
    },
  },
} satisfies PaneTrials;
