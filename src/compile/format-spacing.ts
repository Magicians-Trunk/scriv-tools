/**
 * The formatting a format gives paragraph spacing, which "Convert to plain text" turns into empty
 * lines: a section layout's Override text and notes formatting, with its text sample's spacing, and
 * a format style's own spacing. A design reads them in, and the library writes them back as
 * Scrivener writes them: the `Override` attribute of a layout's `<Formatting>`, and `\sb` and `\sa`
 * in the RTF of its `<Text>` sample or a style's `<Format>`.
 */
import { z } from 'zod';
import type { DocumentText } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';
import { sampleSpacing } from './sample-spacing.ts';

/** The schema of a whole number from 0 that a design gives, such as a count or a spacing in twips. */
export const countSchema = z.int().nonnegative();

/** The schema of space before and after a paragraph, in twips, as a design gives it: 0 for none. */
export const spacingDesignSchema = z.object({
  /** The space before, in twips. */
  spaceBefore: countSchema.optional(),
  /** The space after, in twips. */
  spaceAfter: countSchema.optional(),
});

/** Space before and after a paragraph. See `spacingDesignSchema`. */
export type SpacingDesign = z.infer<typeof spacingDesignSchema>;

/** The schema of a section layout's formatting, as a design gives it. */
export const layoutFormattingDesignSchema = z.object({
  /** "Override text and notes formatting": text in no style takes the layout's text formatting. */
  overrideFormatting: z.boolean(),
  /** The space before each paragraph in the layout's text formatting, in twips, with a text sample. */
  textSpaceBefore: countSchema.optional(),
  /** The space after each paragraph in the layout's text formatting, in twips, with a text sample. */
  textSpaceAfter: countSchema.optional(),
});

/** A section layout's formatting. See `layoutFormattingDesignSchema`. */
export type LayoutFormattingDesign = z.infer<typeof layoutFormattingDesignSchema>;

/** A document's spacing, 0 where it has none, or nothing without a paragraph. */
function spacingDesign(document: DocumentText | undefined): SpacingDesign {
  const spacing = document && sampleSpacing(document);
  if (!spacing) {
    return {};
  }
  return { spaceBefore: spacing.spaceBefore ?? 0, spaceAfter: spacing.spaceAfter ?? 0 };
}

/** A layout's override and its text sample's spacing. */
export function layoutFormattingDesign(model: SectionLayoutModel): LayoutFormattingDesign {
  const { spaceBefore, spaceAfter } = spacingDesign(model.formatting?.text?.document);
  return {
    overrideFormatting: model.formatting?.override === true,
    ...(spaceBefore === undefined
      ? {}
      : { textSpaceBefore: spaceBefore, textSpaceAfter: spaceAfter }),
  };
}

/** A format style's own spacing: only a paragraph style's formatting has any. */
export const styleSpacingDesign = (style: FormatStyleModel): SpacingDesign =>
  style.type === 'Char' ? {} : spacingDesign(style.format);

/** Sets the spacing of each of a document's paragraphs, as Scrivener's formatting bar does. */
function setSpacing(document: DocumentText, given: SpacingDesign) {
  for (const { format } of document.paragraphs) {
    for (const key of ['spaceBefore', 'spaceAfter'] as const) {
      const value = given[key];
      if (value === undefined) {
        continue;
      }
      // Scrivener writes no `\sb0` or `\sa0`.
      if (value === 0) {
        delete format[key];
      } else {
        format[key] = value;
      }
    }
  }
}

/** The given spacing that differs from what the model holds. */
function changedSpacing(given: SpacingDesign, held: SpacingDesign): SpacingDesign | undefined {
  const changed: SpacingDesign = {};
  for (const key of ['spaceBefore', 'spaceAfter'] as const) {
    const value = given[key];
    if (value !== undefined && value !== held[key]) {
      changed[key] = value;
    }
  }
  return Object.keys(changed).length === 0 ? undefined : changed;
}

/** Puts a layout design's override and text spacing on its model, and touches only what differs. */
export function setLayoutFormatting(model: SectionLayoutModel, design: LayoutFormattingDesign) {
  const was = layoutFormattingDesign(model);
  const { formatting } = model;
  if (design.overrideFormatting !== was.overrideFormatting) {
    if (!formatting) {
      throw new EditError(`The layout "${model.name}" has no formatting to override with.`);
    }
    formatting.override = design.overrideFormatting;
  }
  const spacing = changedSpacing(
    { spaceBefore: design.textSpaceBefore, spaceAfter: design.textSpaceAfter },
    { spaceBefore: was.textSpaceBefore, spaceAfter: was.textSpaceAfter },
  );
  if (!spacing) {
    return;
  }
  const text = formatting?.text;
  if (!text) {
    throw new EditError(`The layout "${model.name}" has no text formatting to space.`);
  }
  setSpacing(text.document, spacing);
}

/** Puts a style design's spacing on its model's own formatting, and touches only what differs. */
export function setStyleSpacing(model: FormatStyleModel, design: SpacingDesign) {
  const spacing = changedSpacing(design, styleSpacingDesign(model));
  if (!spacing) {
    return;
  }
  // A sample with no paragraph has nowhere to hold spacing.
  if (model.type === 'Char' || !model.format?.paragraphs.length) {
    throw new EditError(
      `The style "${model.name}" has no paragraph formatting of its own to space.`,
    );
  }
  setSpacing(model.format, spacing);
}
