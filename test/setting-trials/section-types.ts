/** The trials of section types and their layouts. */
import type { PaneTrials, Setup } from '../setting-trial.ts';

/** The layout that the project gives its documents. */
const layout = (layoutId: string): Setup => ({
  compile: (settings) =>
    void (settings.formats = settings.formats.map((choices) => ({
      ...choices,
      sectionLayouts: choices.sectionLayouts.map((type) =>
        type.typeId === 'T-SECTION' ? { ...type, layoutId } : type,
      ),
    }))),
});

/** Documents whose sections show the text alone. */
const textOnly: Setup = {
  format: (format) =>
    void (format.sectionLayouts = format.sectionLayouts.map((held) =>
      held.id === 'L-HEADING' ? { ...held, include: { text: true } } : held,
    )),
};

export const sectionTypesTrials = {
  'format-choices': {
    set: { 'CompileSettings/CurrentFileType': 'txt' },
  },
  layout: { base: textOnly, ...layout('L-HEADING') },
  'as-is': layout('AS-IS'),
  'no-layout': {
    compile: (settings) =>
      void (settings.formats = settings.formats.map((choices) => ({
        ...choices,
        sectionLayouts: choices.sectionLayouts.filter(({ typeId }) => typeId !== 'T-SECTION'),
      }))),
  },
  'item-type': { base: { ...textOnly, item: {} }, item: { section: 'T-HEADING' } },
  'subdocument-type': {
    base: {
      ...textOnly,
      items: [
        { id: 'P', type: 'Folder', title: 'P', children: [{ id: 'A', title: 'A', text: 'one' }] },
      ],
    },
    items: [
      {
        id: 'P',
        type: 'Folder',
        title: 'P',
        childSection: 'T-HEADING',
        children: [{ id: 'A', title: 'A', text: 'one' }],
      },
    ],
  },
  'types-by-structure': {
    base: textOnly,
    scrivx: (scrivx) => void (scrivx.sectionTypes.levels.files = ['T-HEADING']),
  },
} satisfies PaneTrials;
