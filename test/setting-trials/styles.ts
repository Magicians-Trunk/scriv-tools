/** The trials of the Styles pane. */
import { field, STYLES } from '../fixture.ts';
import { PARA } from '../rtf-builder.ts';
import { inParagraphStyle, inStyle } from '../setting-trial.ts';
import type { FormatStyleModel } from '../../src/compile/scrformat-layouts.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';
import { RICH } from './rich-project.ts';

/** Each style of the format. */
const STYLE = 'CompileFormat/Styles/Style';

const CONVERTING = { 'CompileSettings/ProjectSettings/Options/ConvertRichTextToMMD': 'Yes' };

/** Text in the project's paragraph style Marked. */
const marked = {
  text: inParagraphStyle('said'),
  item: { styles: [STYLES.marked] },
} satisfies Setup;

/** Text in a character style of the project. */
const span = {
  text: `a ${inStyle('loud*')}`,
  item: { styles: ['S-LOUD'] },
  styles: [{ name: 'Loud', id: 'S-LOUD', type: 'Char' }],
} satisfies Setup;

/** Gives the format these styles, in place of its own of their names. */
const styles = (...changes: (Partial<FormatStyleModel> & { name: string })[]): Setup => ({
  format: (format) =>
    void (format.styles = [
      ...format.styles!.filter(({ name }) => !changes.some((change) => change.name === name)),
      ...changes.map((change) => ({
        id: `F-${change.name}`,
        type: change.name === 'Marked' ? 'Para' : 'Char',
        ...change,
      })),
    ]),
});

/** The style that the text of the rich project is in, as its format has it. */
const LOUD = { name: 'Loud', prefix: '!', suffix: '!' };

export const stylesTrials = {
  name: { base: span, ...styles({ name: 'Loud', prefix: '!' }) },
  type: {
    base: {
      ...span,
      text: `<$Scr_Cs::1><$Scr_Ps::0>said<!$Scr_Cs::1><!$Scr_Ps::0>`,
      item: { styles: [STYLES.marked, 'S-LOUD'] },
      ...styles({ name: 'Loud', prefix: '~' }, { name: 'Marked', type: 'Para+Char', prefix: '!' }),
    },
    ...styles({ name: 'Loud', prefix: '~' }, { name: 'Marked', type: 'Para', prefix: '!' }),
  },
  'same-name': {
    base: marked,
    format: (format) => void format.styles!.push({ name: 'Marked', id: 'F-TWO', type: 'Para' }),
  },
  'delete-text': { base: span, ...styles({ name: 'Loud', deleteText: true }) },
  'raw-markup': {
    base: { ...span, set: CONVERTING },
    ...styles({ name: 'Loud', rawMarkup: true }),
  },
  'paragraph-style-prefix': { base: marked, ...styles({ name: 'Marked', prefix: '!' }) },
  'paragraph-style-suffix': { base: marked, ...styles({ name: 'Marked', suffix: '!' }) },
  'character-style-prefix': { base: span, ...styles({ name: 'Loud', prefix: '!' }) },
  'character-style-suffix': { base: span, ...styles({ name: 'Loud', suffix: '!' }) },
  'paragraph-prefix': { base: marked, ...styles({ name: 'Marked', paraPrefix: '! ' }) },
  'paragraph-spacing': {
    base: {
      ...marked,
      text: `${inParagraphStyle('said')}${PARA}so`,
      ...styles({ name: 'Marked' }),
      set: { 'CompileFormat/Transformations/PlainTextConversion@State': 'On' },
    },
    ...styles({ name: 'Marked', format: field(String.raw`\pard\sa240 x`) }),
  },
  look: {
    base: { ...span, set: CONVERTING },
    ...styles({ name: 'Loud', format: field(String.raw`{\b x}`) }),
  },
  'look-unplaced': {
    base: { ...span, text: `a${inStyle('loud')}b`, set: CONVERTING, ...styles(LOUD) },
    ...styles({ ...LOUD, format: field(String.raw`{\b x}`) }),
  },
  'header-level': {
    base: { ...marked, set: CONVERTING },
    ...styles({ name: 'Marked', format: field('<$Scr_H::2>x<!$Scr_H::2>') }),
  },
  'paragraph-suffix': { base: marked, ...styles({ name: 'Marked', paraSuffix: '!' }) },
  indents: { base: RICH, ...styles({ ...LOUD, format: field(String.raw`\pard\li400\fi200 x`) }) },
  id: { base: RICH, ...styles({ ...LOUD, id: 'F-OTHER' }) },
  // Scrivener writes Single paragraphs only on a Flatten first indent that holds Yes or No.
  'single-paragraphs': {
    base: { ...RICH, set: { ...RICH.set, [`${STYLE}/RemoveFirstIndent`]: 'No' } },
    set: {
      [`${STYLE}/RemoveFirstIndent@SingleParasOnly`]: 'Yes',
      [`${STYLE}/SingleParasOnly`]: 'Yes',
    },
  },
} satisfies PaneTrials;
