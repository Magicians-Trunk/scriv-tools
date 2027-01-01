/**
 * The styles of a new project, each made from its look, and the look of Scrivener's own code block,
 * which a project without one takes.
 */
import { headingMarkers, sampleOf, tabStops } from '../../document/sample-look.ts';
import type { SampleLook } from '../../document/sample-look.ts';
import { FENCE_LINE } from '../../markdown/fence-words.ts';
import type { ParagraphFormat } from '../../rtf/rich-text.ts';
import type { IdSource } from '../project-ids.ts';
import type { ProjectStyle, StyleType } from '../project-styles.ts';

/** The font of a new project's text, and its size in points. */
export const TEXT_FONT = { font: 'Helvetica', size: 13 };
const BOLD = { ...TEXT_FONT, font: 'Helvetica-Bold' };
const OBLIQUE = { ...TEXT_FONT, font: 'Helvetica-Oblique' };
const CODE = { font: 'Menlo-Regular', size: 11 };

/** The space after a paragraph, in twips: a line of the text. */
export const SPACED: ParagraphFormat = { spaceAfter: 280 };
/** The indent of a block, in twips. */
const INDENTED: ParagraphFormat = { leftIndent: 720 };

/** A list's hanging indent, with a stop for its marker. */
const LISTED: ParagraphFormat = {
  tabs: tabStops(220, 500, 2),
  defaultTab: 720,
  leftIndent: 720,
  firstIndent: -720,
};

/** The size of each level of heading, in points. */
const HEADING_SIZES = [20, 17, 15, 14, 13, 13];

/** A style's look and what else its element says. */
export interface StyleValues {
  name: string;
  type: StyleType;
  look: SampleLook;
  fontChange?: string;
  shortcut?: string;
  /** Whether the next paragraph takes the style again. */
  goesOn?: boolean;
  lists?: string[];
}

/** The digits of the styles that Scrivener's Format menu gives one, by name. */
const DIGITS = new Map([
  ['Centered Text', '1'],
  ['Block Quote', '2'],
  ['Caption', '3'],
  ['Heading 1', '4'],
  ['Heading 2', '5'],
  ['Attribution', ''],
]);

/** The look of a heading, by its level. */
const headingLook = (level: number): SampleLook => ({
  ...BOLD,
  size: HEADING_SIZES[level - 1]!,
  bold: true,
  paragraph: SPACED,
  markers: headingMarkers(level, TEXT_FONT.font, TEXT_FONT.size),
});

const paragraphStyle = (name: string, look: Partial<SampleLook> = {}): StyleValues => ({
  name,
  type: 'Para',
  look: { ...TEXT_FONT, ...look },
});

const characterStyle = (name: string, look: SampleLook, fontChange?: string): StyleValues => ({
  name,
  type: 'Char',
  look,
  ...(fontChange === undefined ? {} : { fontChange }),
});

const FACE_AND_SIZE = 'Face+Size';

/** The styles of a new project, in the order of its Format menu. */
export const BLANK_STYLES: readonly StyleValues[] = [
  ...HEADING_SIZES.map((_, index): StyleValues => ({
    name: `Heading ${index + 1}`,
    type: 'Para+Char',
    fontChange: 'Size',
    look: headingLook(index + 1),
  })),
  paragraphStyle('Centered Text', { paragraph: { ...SPACED, alignment: 'center' } }),
  paragraphStyle('Block Quote', { ...OBLIQUE, paragraph: { ...INDENTED, ...SPACED } }),
  paragraphStyle('Attribution', {
    paragraph: { ...INDENTED, ...SPACED, alignment: 'right' },
  }),
  {
    name: 'Code Block',
    type: 'Para+Char',
    fontChange: FACE_AND_SIZE,
    look: { ...CODE, paragraph: { leftIndent: 360 } },
    goesOn: true,
  },
  characterStyle('Code Span', CODE, FACE_AND_SIZE),
  { ...paragraphStyle('Bullet List', { paragraph: LISTED }), lists: ['{disc}'] },
  { ...paragraphStyle('Numbered List', { paragraph: LISTED }), lists: ['{decimal}.'] },
  paragraphStyle('Caption', { ...OBLIQUE, size: 11, paragraph: SPACED }),
  characterStyle('Strong', BOLD),
  characterStyle('Emphasis', OBLIQUE),
  characterStyle('Strong Emphasis', { ...TEXT_FONT, font: 'Helvetica-BoldOblique' }),
  paragraphStyle('Note', { paragraph: { ...INDENTED, ...SPACED } }),
  characterStyle('Keyboard', CODE, FACE_AND_SIZE),
  ...['Tip', 'Important', 'Warning', 'Caution'].map((name) =>
    paragraphStyle(name, { paragraph: INDENTED }),
  ),
];

/** The look of the "Code Block" that Scrivener gives a project: an indented block in a code font. */
const STOCK_CODE_BLOCK: StyleValues = {
  name: 'Code Block',
  type: 'Para+Char',
  fontChange: FACE_AND_SIZE,
  look: { ...CODE, paragraph: { ...INDENTED, tabs: tabStops(720, 360, 5) } },
  goesOn: true,
};

/** The look of what a code block's fence says, in the first line of the block: larger than the code. */
const STOCK_FENCE_LINE = characterStyle(
  FENCE_LINE,
  { ...CODE, size: TEXT_FONT.size },
  FACE_AND_SIZE,
);

/** A style of a project, from its values. */
function projectStyle(values: StyleValues, ids: IdSource): ProjectStyle {
  const { name, type, look, fontChange, goesOn, lists } = values;
  const id = ids(`style ${name}`);
  const shortcut = DIGITS.get(name);
  return {
    name,
    id,
    type,
    ...(fontChange === undefined ? {} : { fontChange }),
    ...(goesOn ? { next: id } : {}),
    ...(shortcut === undefined ? {} : { shortcut }),
    format: sampleOf(look),
    ...(lists ? { lists } : {}),
  };
}

/** The styles of a project from their values, with IDs from `ids`. */
export const projectStyles = (styles: readonly StyleValues[], ids: IdSource): ProjectStyle[] =>
  styles.map((values) => projectStyle(values, ids));

/** The styles of a new project, with IDs from `ids`. */
export const blankStyles = (ids: IdSource): ProjectStyle[] => projectStyles(BLANK_STYLES, ids);

/** The style for code blocks that a project without one takes, with an ID from `ids`. */
export const stockCodeBlock = (ids: IdSource): ProjectStyle => projectStyle(STOCK_CODE_BLOCK, ids);

/** The character style of what a code block's fence says, with an ID from `ids`. */
export const stockFenceLine = (ids: IdSource): ProjectStyle => projectStyle(STOCK_FENCE_LINE, ids);
