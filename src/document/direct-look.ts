/** The direct formatting of a document's text, and the marks that Markdown gives it. */
import type { LeftOutId } from '../compile/register/left-out-id.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';
import { unwrittenLook } from './markup-left-out.ts';

/** The direct formatting of the document's own text, which the conversion of rich text writes. */
export interface DirectLook {
  bold: boolean;
  italic: boolean;
  /** The rest of its formatting, which the conversion goes on without. */
  leftOut?: readonly LeftOutId[];
  /** What gives it bold or italics besides the text itself: a layout or a style. */
  given?: LookGiver;
}

/** What gives text bold or italics: the setting of a layout or a style, and what holds it. */
export interface LookGiver {
  /** The setting that the compile warns of where Markdown would not read the marks. */
  setting: LeftOutId;
  /** What holds it, such as `the style "Loud"`. */
  holder?: string;
}

/** Bold or italics that a format gives text, over what the document gives it. */
export interface GivenLook {
  /** The text is bold. */
  bold?: true;
  /** The text is in italics. */
  italic?: true;
}

/** The look of text with what the format's styles and the section layout give it. */
export const withGiven = (
  look: DirectLook | undefined,
  ...given: (GivenLook | undefined)[]
): DirectLook => ({
  ...look,
  bold: look?.bold === true || given.some((each) => each?.bold),
  italic: look?.italic === true || given.some((each) => each?.italic),
});

/** The look of text in a format, as the conversion of rich text reads it. */
export function directLook(format: CharacterFormat): DirectLook {
  const look: DirectLook = { bold: format.bold === true, italic: format.italic === true };
  // Scrivener underlines a link itself, so only text outside links has an underline of its own.
  const leftOut = format.field === undefined ? unwrittenLook(format) : [];
  return leftOut.length > 0 ? { ...look, leftOut } : look;
}

/** MultiMarkdown's markers for bold, italic, or both. None for neither. */
export function lookMarker({ bold, italic }: { bold?: boolean; italic?: boolean }): string {
  return (bold ? '**' : '') + (italic ? '*' : '');
}
