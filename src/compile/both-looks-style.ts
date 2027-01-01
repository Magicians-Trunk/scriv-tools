/**
 * The character style of bold with italics, for a project from before a new project had one: in the
 * project's list of styles, and in its format, which writes the marks of both.
 */
import { plainDocument } from '../document/document.ts';
import { changeLook } from '../edit/edit-styles.ts';
import { writesBothLooks } from '../markdown/look-styles.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Project } from '../project/project.ts';
import { SAMPLE_TEXT, styleLook } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import type { FoundFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { setDesign } from './format-edit.ts';
import { addFormatStyle, addProjectStyle } from './format-manage.ts';

/** The name of the style in a new project. */
export const BOTH_LOOKS_STYLE = 'Strong Emphasis';

/** The marks of bold with italics, which go before the text and after it. */
const BOTH_MARKS = '***';

const isCalledSo = ({ name }: { name: string }) => name === BOTH_LOOKS_STYLE;

/** Whether a style looks bold and italic at once. */
function isBoldItalic(style: ProjectStyle): boolean {
  const { bold, italic } = styleLook(style);
  return bold && italic;
}

/**
 * Whether a project and its format can take the style of bold with italics. They can't where the name
 * goes to a style for paragraphs or to one with another look, or where the format has the style and writes something else for it,
 * since that is the person's own.
 *
 * @param model - What the compile reads.
 */
export function takesBothLooksStyle({
  project,
  format,
}: Pick<ScrivenerModel, 'project' | 'format'>): boolean {
  const held = project.styles.find(isCalledSo);
  const written = format.styles.get(BOTH_LOOKS_STYLE);
  return (
    (held === undefined || (held.type === 'Char' && isBoldItalic(held))) &&
    (written === undefined || (written.characterOnly === true && writesBothLooks(written)))
  );
}

/**
 * Gives a project and its format the style of bold with italics, each where it has none. All else in
 * the format stays as it is.
 *
 * @param project - The project, which the caller saves with the format.
 * @param found - The format.
 */
export function addBothLooksStyle(project: Project, found: FoundFormat): void {
  if (!project.styles.some(isCalledSo)) {
    const sample = plainDocument(SAMPLE_TEXT);
    changeLook(sample, 0, { bold: true, italic: true, start: 0, end: SAMPLE_TEXT.length });
    addProjectStyle(project, BOTH_LOOKS_STYLE, 'Char').format = sample;
  }
  if (readFormatDesign(found).styles.some(isCalledSo)) {
    return;
  }
  addFormatStyle(project, found, BOTH_LOOKS_STYLE, 'Char');
  const styles = readFormatDesign(found).styles.map((style) =>
    isCalledSo(style) ? { ...style, prefix: BOTH_MARKS, suffix: BOTH_MARKS } : style,
  );
  setDesign(project, found, { styles });
}
