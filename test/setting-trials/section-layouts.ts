/** The trials of the Section Layouts pane. */
import { field } from '../fixture.ts';
import { listItem, LIST, PARA } from '../rtf-builder.ts';
import { both, inStyle } from '../setting-trial.ts';
import type { FormattingSample, LayoutFormatting } from '../../src/compile/scrformat-layouts.ts';
import type { Scrformat } from '../../src/compile/scrformat.ts';
import type { PaneTrials, Trial } from '../setting-trial.ts';
import { RICH } from './rich-project.ts';
import { listing } from './table-of-contents.ts';

const LAYOUT = 'CompileFormat/SectionLayouts/Layout';
const OPTIONS = 'CompileSettings/ProjectSettings/Options';
const CONVERTING = { [`${OPTIONS}/ConvertRichTextToMMD`]: 'Yes' };

/** A part of a layout that a trial gives a look. */
type Part = Exclude<keyof LayoutFormatting, 'kept'>;

/** The text of a sample in the format's style F-LOUD, which writes `!` around it. */
const LOUD: FormattingSample = { styleIds: ['F-LOUD'], document: field(inStyle('x')) };

/** The format with the style F-LOUD, and what else it sets. */
const loud = (format: Scrformat, style: object = { prefix: '!', suffix: '!' }) =>
  void format.styles!.push({ name: 'Loud', id: 'F-LOUD', type: 'Char', ...style });

/** Gives a part of each layout a sample of its formatting. */
const part =
  (key: Part, sample: FormattingSample, override = false) =>
  (format: Scrformat) => {
    for (const layout of format.sectionLayouts) {
      layout.formatting = { override, [key]: sample };
    }
  };

/** A part in the style F-LOUD, over a project whose sections write the part. */
const styledPart = (key: Part, set: Record<string, string> = {}): Trial => ({
  base: { format: (format) => loud(format), set },
  format: part(key, LOUD),
});

/** The text of each layout's prefix or suffix. */
const side =
  (key: 'prefix' | 'suffix', rtf: string, styleIds: string[] = []) =>
  (format: Scrformat) => {
    for (const layout of format.sectionLayouts) {
      layout[key] = { document: { ...field(rtf), styleIds } };
    }
  };

const PREFIX = { [`${LAYOUT}/Titles/Prefix`]: 'Nr ' };
const SUFFIX = { [`${LAYOUT}/Titles/Suffix`]: ' end' };
const BOLD = String.raw`{\b loud}`;
const BULLETS = `${LIST}${listItem(1, 0, '-', 'item')}`;

/** A style that writes `!` around its text in a document, and deletes it here. */
const DELETED = { prefix: '!', suffix: '!', deleteText: true };

export const sectionLayoutsTrials = {
  names: { base: RICH, set: { [`${LAYOUT}@Name`]: 'Other' } },
  title: {
    base: { set: { [`${LAYOUT}/Include@Titles`]: 'No' } },
    set: { [`${LAYOUT}/Include@Titles`]: 'Yes' },
  },
  metadata: {
    base: { scrivx: (scrivx) => void (scrivx.customFields = []) },
    set: { [`${LAYOUT}/Include@MetaData`]: 'Yes' },
  },
  synopsis: { set: { [`${LAYOUT}/Include@Synopses`]: 'Yes' } },
  notes: { set: { [`${LAYOUT}/Include@Notes`]: 'Yes' } },
  text: {
    base: { set: { [`${LAYOUT}/Include@Text`]: 'No' } },
    set: { [`${LAYOUT}/Include@Text`]: 'Yes' },
  },
  'placeholder-titles': {
    base: { item: { title: undefined } },
    set: { 'CompileFormat/FormattingOptions/IncludePlaceholderTitles': 'Yes' },
  },
  'placeholder-titles-plain': {
    base: { item: { title: undefined }, set: PREFIX },
    set: { 'CompileFormat/FormattingOptions/PlaceholderTitlesOmitPrefixAndSuffix': 'Yes' },
  },
  subtitles: {
    base: { set: { [`${LAYOUT}/Include@Notes`]: 'Yes' } },
    set: { 'CompileFormat/FormattingOptions/IncludeSubtitles': 'Yes' },
  },
  'notes-order': {
    base: { set: { [`${LAYOUT}/Include@Notes`]: 'Yes' } },
    set: { 'CompileFormat/FormattingOptions/NotesBeforeText': 'Yes' },
  },
  'closing-hashes': { set: { 'CompileFormat/MMD/AddClosingHashesToTitles': 'Yes' } },
  'title-style': styledPart('title'),
  'title-prefix-style': styledPart('titlePrefix', PREFIX),
  'title-suffix-style': styledPart('titleSuffix', SUFFIX),
  'metadata-style': {
    ...styledPart('metadata', { [`${LAYOUT}/Include@MetaData`]: 'Yes' }),
    scrivx: (scrivx) => void (scrivx.customFields = []),
    base: {
      format: (format) => loud(format),
      scrivx: (scrivx) => void (scrivx.customFields = []),
      set: { [`${LAYOUT}/Include@MetaData`]: 'Yes' },
    },
  },
  'synopsis-style': styledPart('synopsis', { [`${LAYOUT}/Include@Synopses`]: 'Yes' }),
  'subtitles-style': {
    base: {
      format: (format) => loud(format, { type: 'Para', prefix: '!', suffix: '!' }),
      set: {
        [`${LAYOUT}/Include@Notes`]: 'Yes',
        'CompileFormat/FormattingOptions/IncludeSubtitles': 'Yes',
      },
    },
    format: part('subtitles', {
      styleIds: ['F-LOUD'],
      document: field('<$Scr_Ps::0>x<!$Scr_Ps::0>'),
    }),
  },
  'notes-style': {
    base: {
      format: (format) => {
        loud(format);
        part('notes', { document: field('x') }, true)(format);
      },
      set: { [`${LAYOUT}/Include@Notes`]: 'Yes' },
    },
    format: part('notes', LOUD, true),
  },
  'text-style': {
    base: { format: part('text', { document: field('x') }, true) },
    format: part(
      'text',
      { styleIds: ['F-MARKED'], document: field('<$Scr_Ps::0>x<!$Scr_Ps::0>') },
      true,
    ),
  },
  'suffix-style-options': {
    base: { format: (format) => loud(format, { deleteText: true }), set: SUFFIX },
    format: part('titleSuffix', LOUD),
  },
  'part-header-level': {
    base: { set: { ...CONVERTING, [`${LAYOUT}/Include@Synopses`]: 'Yes' } },
    format: part('synopsis', { document: field('<$Scr_H::2>x<!$Scr_H::2>') }),
  },
  'part-look': { base: { set: CONVERTING }, format: part('title', { document: field(BOLD) }) },
  'text-spacing': {
    base: { set: { 'CompileFormat/Transformations/PlainTextConversion@State': 'On' } },
    format: part('text', { document: field(String.raw`\pard\sa240 x`) }, true),
  },
  'part-spacing': {
    base: {
      set: {
        'CompileFormat/Transformations/PlainTextConversion@State': 'On',
        [`${LAYOUT}/Titles/RunInHead`]: 'Yes',
      },
    },
    format: part('title', { document: field(String.raw`\pard\sa240 x`) }),
  },
  'title-spacing-no-link': {
    base: { set: { 'CompileFormat/Transformations/PlainTextConversion@State': 'On' } },
    format: part('title', { document: field(String.raw`\pard\sa240 x`) }),
  },
  'override-formatting': {
    base: {
      format: part('text', { document: field(String.raw`\pard\sa240 x`) }),
      set: { 'CompileFormat/Transformations/PlainTextConversion@State': 'On' },
    },
    set: { [`${LAYOUT}/Formatting@Override`]: 'Yes' },
  },
  'title-prefix': { set: PREFIX },
  'title-suffix': { set: SUFFIX },
  'title-case': { set: { [`${LAYOUT}/Titles/TitleCase`]: 'Uppercase' } },
  'title-prefix-case': {
    base: { set: PREFIX },
    set: { [`${LAYOUT}/Titles/Prefix@Case`]: 'Uppercase' },
  },
  'title-suffix-case': {
    base: { set: SUFFIX },
    set: { [`${LAYOUT}/Titles/Suffix@Case`]: 'Uppercase' },
  },
  'run-in-head': { set: { [`${LAYOUT}/Titles/RunInHead`]: 'Yes' } },
  'prefix-inside-hashes': {
    base: { set: { ...PREFIX, [`${LAYOUT}/Titles/Prefix@HashesInside`]: 'Yes' } },
    set: { [`${LAYOUT}/Titles/Prefix@HashesInside`]: 'No' },
  },
  'suffix-inside-hashes': {
    base: {
      set: {
        ...SUFFIX,
        [`${LAYOUT}/Titles/Suffix@HashesInside`]: 'Yes',
        'CompileFormat/MMD/AddClosingHashesToTitles': 'Yes',
      },
    },
    set: { [`${LAYOUT}/Titles/Suffix@HashesInside`]: 'No' },
  },
  'hash-count': { set: { [`${LAYOUT}/Titles/MMDHashCount`]: '4' } },
  'page-padding': {
    base: {
      set: {
        [`${LAYOUT}/Separators@UseDefault`]: 'No',
        [`${LAYOUT}/Separators/Before@Type`]: 'PageBreak',
      },
    },
    set: { [`${LAYOUT}/PagePadding`]: '3' },
  },
  'uppercase-words': { set: { [`${LAYOUT}/UppercasedFirstWords`]: '2' } },
  prefix: { format: side('prefix', 'before') },
  'prefix-style': {
    base: { format: both((format) => loud(format, DELETED), side('prefix', 'before')) },
    format: side('prefix', inStyle('before'), ['F-LOUD']),
  },
  'prefix-look': {
    base: { format: side('prefix', 'loud'), set: CONVERTING },
    format: side('prefix', BOLD),
  },
  'prefix-blocks': { format: side('prefix', BULLETS) },
  'prefix-after-title': {
    base: { format: side('prefix', 'before') },
    set: { [`${LAYOUT}/Prefix@AfterTitle`]: 'Yes' },
  },
  suffix: { format: side('suffix', 'after') },
  'suffix-style': {
    base: { format: both((format) => loud(format, DELETED), side('suffix', 'after')) },
    format: side('suffix', inStyle('after'), ['F-LOUD']),
  },
  'suffix-look': {
    base: { format: side('suffix', 'loud'), set: CONVERTING },
    format: side('suffix', BOLD),
  },
  'suffix-blocks': { format: side('suffix', `${PARA}${BULLETS}`) },
  'suffix-after-subdocuments': {
    base: { format: side('suffix', 'after') },
    set: { [`${LAYOUT}/Suffix@AfterSubdocs`]: 'Yes' },
  },
  'hide-in-contents': {
    base: listing,
    format: ({ sectionLayouts }) =>
      void (sectionLayouts.find(({ id }) => id === 'L-HEADING')!.hideInToc = true),
  },
  fonts: {
    base: { ...RICH, format: both(RICH.format, part('text', { document: field('x') }, true)) },
    format: part('text', { document: field(String.raw`\f1\fs40\cf1 x`) }, true),
  },
  'sample-text': {
    base: { ...RICH, format: both(RICH.format, part('text', { document: field('x') }, true)) },
    format: part('text', { document: field('other words') }, true),
  },
} satisfies PaneTrials;
