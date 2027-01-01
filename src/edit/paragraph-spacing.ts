/**
 * A paragraph's own space before and after it, as Format > Paragraph > Line and Paragraph Spacing
 * sets it: the space where it is not what its paragraph style gives. A paragraph in no style has no
 * space of its own but what it sets.
 */
import type { DocumentText } from '../document/document.ts';
import type { ParagraphFormat } from '../rtf/rich-text.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { openAtText } from './edit-markers.ts';
import type { Open, OpenAt } from './edit-markers.ts';
import { EditError, paragraphAt, sampleOf, styleAt } from './edit-pieces.ts';
import type { Styles } from './edit-pieces.ts';

/** The space before and after a paragraph, in points. */
export interface ParagraphSpace {
  /** The space before it, in points. */
  spaceBefore?: number;
  /** The space after it, in points. */
  spaceAfter?: number;
}

/** A space an edit gives: points, or `null` for the space of the paragraph's style. */
export type SpaceChange = { [Side in keyof ParagraphSpace]?: number | null };

/** The sides of a paragraph that have a space. */
export const SPACE_SIDES = ['spaceBefore', 'spaceAfter'] as const;

/** RTF measures in twips: twenty to a point. */
export const TWIPS_PER_POINT = 20;

/** The space a paragraph format gives a side, in points: none is 0. */
const pointsOf = (format: ParagraphFormat, side: keyof ParagraphSpace) =>
  (format[side] ?? 0) / TWIPS_PER_POINT;

/** The space before and after a paragraph of a format, in points. */
export const pointsIn = (format: ParagraphFormat = {}): Required<ParagraphSpace> => ({
  spaceBefore: pointsOf(format, 'spaceBefore'),
  spaceAfter: pointsOf(format, 'spaceAfter'),
});

/** The paragraph format a style gives a paragraph: none for no style, or a character style. */
const styleFormat = (style: ProjectStyle | undefined): ParagraphFormat =>
  style && style.type !== 'Char' ? sampleOf(style).format : {};

/** The paragraph format of the style a document's paragraph is in. */
const formatAt = (project: Styles, document: DocumentText, index: number, open?: Open) =>
  styleFormat(styleAt(project, document, openAtText(document, index, open).paragraph));

/**
 * A paragraph's own space: each side whose space is not its style's, or with no style, not 0.
 *
 * @param project - The project's styles.
 * @param document - The document.
 * @param index - The paragraph's index in the document, from 0.
 * @param open - What is open where the paragraph starts.
 * @returns The sides with a space of their own, in points. Empty when it has none.
 */
export function ownSpace(
  project: Styles,
  document: DocumentText,
  index: number,
  open: Open,
): ParagraphSpace {
  const { format } = document.paragraphs[index]!;
  const styled = formatAt(project, document, index, open);
  const own: ParagraphSpace = {};
  for (const side of SPACE_SIDES) {
    const points = pointsOf(format, side);
    if (points !== pointsOf(styled, side)) {
      own[side] = points;
    }
  }
  return own;
}

/**
 * A change as the paragraph's style would read it back: a space that is its style's own is
 * `null`, since the paragraph then has no space of its own.
 *
 * @param project - The project's styles.
 * @param style - The paragraph style's name, or none.
 * @param change - The space asked for.
 * @returns The sides the change gives, each that its style gives as `null`.
 */
export function spaceAsRead(
  project: Styles,
  style: string | undefined,
  change: SpaceChange,
): SpaceChange {
  const styled = styleFormat(project.styles.find(({ name }) => name === style));
  const read: SpaceChange = {};
  for (const side of SPACE_SIDES) {
    const asked = change[side];
    if (asked !== undefined) {
      read[side] = asked === pointsOf(styled, side) ? null : asked;
    }
  }
  return read;
}

/** Twips from points, refusing what no paragraph can have. */
function twipsOf(side: keyof ParagraphSpace, points: unknown): number {
  if (typeof points !== 'number' || !Number.isFinite(points) || points < 0) {
    throw new EditError(`A paragraph's "${side}" is a number of points, 0 or more, or null.`);
  }
  return Math.round(points * TWIPS_PER_POINT);
}

/**
 * Gives a paragraph its space before and after. A number of points sets a side. `null` gives it
 * its style's space, or with none, no space. A side left out stays.
 *
 * @param project - The project's styles.
 * @param document - The document, changed in place.
 * @param index - The paragraph's index in the document, from 0.
 * @param change - The space of each side to change.
 * @param opens - What is open where each paragraph starts, from a caller that knows it. Without
 *   it, a read from the document's start finds it.
 * @throws {@link EditError} When the document has no such paragraph, or a space is not 0 or more.
 */
export function setSpace(
  project: Styles,
  document: DocumentText,
  index: number,
  change: SpaceChange,
  opens?: OpenAt,
): void {
  const paragraph = paragraphAt(document, index);
  const format = { ...paragraph.format };
  const styled = formatAt(project, document, index, opens?.(index));
  for (const side of SPACE_SIDES) {
    const points = change[side];
    if (points === undefined) {
      continue;
    }
    const twips = points === null ? styled[side] : twipsOf(side, points);
    if (twips === undefined || twips === 0) {
      delete format[side];
    } else {
      format[side] = twips;
    }
  }
  paragraph.format = format;
}
