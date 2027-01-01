/** The trials of the Separators pane. */
import { STYLES } from '../fixture.ts';
import { readDocumentText } from '../../src/document/document.ts';
import { BULLET, LIST, listItem, PARA } from '../rtf-builder.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';

const SETTINGS = 'CompileFormat/SeparatorSettings';
const LAYOUT = 'CompileFormat/SectionLayouts/Layout';

/** A custom separator at a path. */
const custom = (at: string, use: Record<string, string> = {}): Record<string, string> => ({
  [at]: '***',
  [`${at}@Type`]: 'Custom',
  ...use,
});

/** The separator after a section, which takes the place of the one before the next. */
const after = (at: string) => custom(`${at}/AfterOverride`, { [`${at}/AfterOverride@Use`]: 'Yes' });

/** Layouts with separators of their own. */
const OWN = { [`${LAYOUT}/Separators@UseDefault`]: 'No' };

/** Two folders, one after the other. */
const folders = {
  items: [
    { id: 'P', type: 'Folder', title: 'P', children: [] },
    { id: 'Q', type: 'Folder', title: 'Q', children: [] },
  ],
} satisfies Setup;

export const separatorsTrials = {
  'folder-before': {
    base: { items: [{ id: 'A', title: 'A' }, ...folders.items] },
    set: custom(`${SETTINGS}/FolderSeparators/Before`),
  },
  'folder-between': { base: folders, set: custom(`${SETTINGS}/FolderSeparators/Between`) },
  'folder-after': { base: folders, set: after(`${SETTINGS}/FolderSeparators`) },
  'file-before': { set: custom(`${SETTINGS}/TextSeparators/Before`) },
  'file-between': { set: custom(`${SETTINGS}/TextSeparators/Between`) },
  'file-after': { set: after(`${SETTINGS}/TextSeparators`) },
  'use-default': {
    base: { set: { ...OWN, ...custom(`${LAYOUT}/Separators/Between`) } },
    set: { [`${LAYOUT}/Separators@UseDefault`]: 'Yes' },
  },
  'layout-before': { base: { set: OWN }, set: custom(`${LAYOUT}/Separators/Before`) },
  'layout-between': { base: { set: OWN }, set: custom(`${LAYOUT}/Separators/Between`) },
  'layout-after': { base: { set: OWN }, set: after(`${LAYOUT}/Separators`) },
  placeholders: {
    set: {
      ...after(`${SETTINGS}/TextSeparators`),
      [`${SETTINGS}/TextSeparators/AfterOverride`]: '<$p>',
    },
  },
  'custom-after-run-on': {
    base: {
      items: [
        {
          id: 'A',
          title: 'A',
          text: `one${PARA}${LIST}${listItem(1, 0, BULLET, 'last')}`.slice(0, -PARA.length),
        },
        { id: 'B', title: 'B' },
      ],
      format: ({ sectionLayouts }) => {
        for (const layout of sectionLayouts) {
          layout.suffix = { afterSubdocs: true, document: readDocumentText('the end') };
        }
      },
      set: {
        ...custom(`${SETTINGS}/TextSeparators/Between`),
        [`${SETTINGS}/TextSeparators/Between`]: '* * *',
      },
    },
    set: custom(`${SETTINGS}/TextSeparators/Between`),
  },
  'page-break-elsewhere': {
    base: { set: { [`${SETTINGS}/TextSeparators/Between@Type`]: 'PageBreak' } },
    set: { 'CompileFormat/SupportedTypes/Type': 'mmd-latex' },
  },
  'blank-line': {
    base: { text: `a${PARA}${PARA}b` },
    set: { [`${LAYOUT}/BlankLineSeparator`]: '***' },
  },
  'ignore-styled-blank-lines': {
    base: {
      text: `<$Scr_Ps::0>a${PARA}${PARA}b<!$Scr_Ps::0>`,
      item: { styles: [STYLES.blockQuote] },
      set: {
        [`${LAYOUT}/BlankLineSeparator`]: '***',
        [`${LAYOUT}/BlankLineSeparator@SkipStyles`]: 'No',
      },
    },
    set: { [`${LAYOUT}/BlankLineSeparator@SkipStyles`]: 'Yes' },
  },
} satisfies PaneTrials;
