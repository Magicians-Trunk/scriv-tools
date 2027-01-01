/**
 * Styles made from text, as Scrivener's Format > Style > New Style From Selection and Redefine
 * Style From Selection make them: the formatting of the text at a place becomes the style's sample.
 */
import { readDocumentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { formatOf, withoutField } from '../edit/edit-styles.ts';
import { named } from '../compile/format-names.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle, StyleType } from '../project/project-styles.ts';
import { rewriteRichText } from '../rtf/rich-text-rewrite.ts';
import type { CharacterFormat, ParagraphFormat } from '../rtf/rich-text.ts';
import { addStylesheetStyle, changeStylesheetStyle } from './list-styles.ts';
import type { StylesheetChange } from './list-styles.ts';

/** A place in a document's text: its paragraph, and how many characters into its words. */
export interface CaretPlace {
  /** The paragraph, from 0. */
  paragraph: number;
  /** How many characters into the paragraph's words. */
  offset: number;
}

/** Which of the text's font settings a style keeps, as Scrivener's New Style sheet asks. */
export interface FontKept {
  /** Include font family: the style gives its text the font's family. */
  family?: boolean | undefined;
  /** Include font size: the style gives its text the font's size. */
  size?: boolean | undefined;
}

/** What a new style from text is: its name, type and font settings, and its own choices. */
export interface StyleFromText extends FontKept, Omit<StylesheetChange, 'name' | 'box'> {
  /** The new style's name. */
  name: string;
  /** `Para`, `Char` or `Para+Char`: Scrivener's Save paragraph style, character attributes, or all. */
  type: StyleType;
}

/** The text node at a place in a paragraph's markup: the one the place is in, or the last. */
function nodeAt(nodes: MarkupNode[], offset: number): MarkupNode | undefined {
  let total = 0;
  const texts = nodes.filter((node) => markupText([node]) !== '');
  return (
    texts.find((node) => {
      total += markupText([node]).length;
      return total > offset;
    }) ?? texts.at(-1)
  );
}

/** What a style keeps of a paragraph's format: its shape, never the list or table it is in. */
const shapeOf = ({ list: _list, table: _table, ...shape }: ParagraphFormat) => shape;

/** What a style keeps of a run's format: its look, never a link's field or a picture. */
function lookOf(format: CharacterFormat): CharacterFormat {
  const { picture: _, ...look } = withoutField(format);
  return look;
}

/**
 * A style's sample from the text at a place: a paragraph style keeps the paragraph's shape, a
 * character style the look of the characters there, and a Paragraph+Character style both.
 *
 * @param document - The document the text is in.
 * @param place - Where the text is: the caret, or the start of the selection.
 * @param type - The style's type, one of `Para`, `Char` and `Para+Char`.
 * @param name - The sample's text, as Scrivener writes a style's name in its sample.
 * @returns The sample, as RTF read into markup.
 * @throws {@link EditError} When the document has no such paragraph.
 */
export function sampleFromText(
  document: DocumentText,
  place: CaretPlace,
  type: StyleType,
  name: string,
): DocumentText {
  const paragraph = document.paragraphs[place.paragraph];
  if (!paragraph) {
    throw new NotFoundError('paragraph', `The document has no paragraph ${place.paragraph}.`);
  }
  const node = nodeAt(paragraph.content, place.offset);
  const character = type.includes('Char')
    ? lookOf(node ? formatOf(node) : paragraph.end.format)
    : {};
  const format = type.startsWith('Para') ? shapeOf(paragraph.format) : {};
  const { settings, fonts, colors } = document;
  const rtf = rewriteRichText('', {
    settings,
    fonts,
    colors,
    lists: [],
    listOverrides: [],
    paragraphs: [
      {
        format,
        content: [{ text: name, format: character }],
        end: { kind: 'document', format: character },
      },
    ],
  });
  return readDocumentText(rtf);
}

/** Scrivener's FontChange: which font settings a style gives its text, or none. */
function keepFont(style: ProjectStyle, { family, size }: FontKept): void {
  const changes = [...(family ? ['Face'] : []), ...(size ? ['Size'] : [])];
  if (changes.length > 0) {
    style.fontChange = changes.join('+');
  } else {
    delete style.fontChange;
  }
}

/**
 * Adds a style made from the text at a place, as New Style From Selection does.
 *
 * @param project - The project, changed in place.
 * @param document - The document the text is in.
 * @param place - Where the text is.
 * @param style - The new style's name, type, font settings, shortcut and next style.
 * @throws {@link EditError} When another style has the name, or a choice does not fit the style.
 */
export function addStyleFromText(
  project: Project,
  document: DocumentText,
  place: CaretPlace,
  { name, type, family, size, ...choices }: StyleFromText,
): void {
  const format = sampleFromText(document, place, type, name);
  addStylesheetStyle(project, name, type);
  const made = named(project.styles, name, 'style');
  made.format = format;
  keepFont(made, { family, size });
  try {
    changeStylesheetStyle(project, name, choices);
  } catch (error) {
    project.styles.splice(project.styles.indexOf(made), 1);
    throw error;
  }
}

/**
 * Gives a style the formatting of the text at a place, as Redefine Style From Selection does: its
 * type stays, and its name, shortcut and next style change as the sheet says.
 *
 * @param project - The project, changed in place.
 * @param styleName - The style's name now.
 * @param document - The document the text is in.
 * @param place - Where the text is.
 * @param change - Its font settings, and its new name, shortcut or next style.
 * @throws {@link EditError} When there is no such style, or a change does not fit it.
 */
export function redefineStyleFromText(
  project: Project,
  styleName: string,
  document: DocumentText,
  place: CaretPlace,
  { family, size, ...change }: FontKept & Omit<StylesheetChange, 'box'>,
): void {
  const style = named(project.styles, styleName, 'style');
  const format = sampleFromText(document, place, style.type, change.name ?? styleName);
  changeStylesheetStyle(project, styleName, change);
  style.format = format;
  keepFont(style, { family, size });
}
