/** How a project gives each item its section type, and each section type its layout. */
import { A_RULE, IN_PROJECT_SETTINGS, noEffect, NOT_PROVEN, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

export const sectionTypes = {
  layout: {
    name: 'Section layout of a section type',
    pane: 'Layout Preview, Assign Section Layouts',
    at: [
      'CompileSettings/FormatSettings/Format/SectionLayouts/Type',
      'CompileSettings/FormatSettings/Format/SectionLayouts/Type@ID',
    ],
    state: written('outstanding', 'It stops on a layout that the format does not hold.'),
    noLabel: 'The window shows it as a row of the section layouts list, with no label.',
  },
  'as-is': {
    name: 'As-Is',
    pane: 'Layout Preview, Assign Section Layouts',
    at: ['CompileSettings/FormatSettings/Format/SectionLayouts/Type'],
    state: written(NOT_PROVEN),
    noLabel: 'The window shows it as a choice of the section layouts list, with no label.',
  },
  'no-layout': {
    name: 'Section type with no layout',
    pane: 'Layout Preview, Assign Section Layouts',
    state: written(NOT_PROVEN),
    noLabel: A_RULE,
  },
  'item-type': {
    name: 'Section type of an item',
    pane: 'Inspector, Metadata',
    state: written('sitting-groups'),
    noLabel: 'The Inspector of the item sets it, not the compile window.',
  },
  'subdocument-type': {
    name: 'Default Subdocument Type',
    pane: 'Inspector, Metadata',
    state: written(NOT_PROVEN),
    noLabel: IN_PROJECT_SETTINGS,
  },
  'types-by-structure': {
    name: 'Default types by structure',
    pane: 'Project Settings, Section Types, Default Types by Structure',
    state: written('outstanding'),
    noLabel: IN_PROJECT_SETTINGS,
  },
  'preview-font': {
    name: 'Font of the layout preview',
    pane: 'Layout Preview',
    state: noEffect('Markdown has no fonts.'),
    noLabel: 'The window sets it with the font menu of the sample, which has no label.',
  },
  'unused-types': {
    name: 'Show Unused Section Types, grouped preview tiles',
    pane: 'Layout Preview',
    state: noEffect('It changes the view in the window only.'),
    labels: ['Show Unused Section Types'],
  },
  'type-order': {
    name: 'Order of the section types',
    pane: 'Project Settings, Section Types',
    state: noEffect('The manual says that the order changes nothing in the output.'),
    noLabel: IN_PROJECT_SETTINGS,
  },
  'format-choices': {
    name: 'Format and file type last used',
    pane: 'Compile for',
    at: [
      'CompileSettings/FormatSettings/Format@ID',
      'CompileSettings/CurrentFileType',
      'CompileSettings/LastUsedFormats/*',
      'CompileSettings@Template',
    ],
    state: noEffect(
      'They say which format and file type the window opens with, and --format chooses another.',
    ),
    noLabel: 'The window keeps it when it closes, with no label.',
  },
} satisfies PaneEntries;
