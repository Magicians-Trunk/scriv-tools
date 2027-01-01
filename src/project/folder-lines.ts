/**
 * The compile format of a project made from a folder of Markdown files, which writes each file with
 * the empty lines that it had. The space after a block writes the empty line after it, and a
 * separator of an empty line would write one more between two sections. A single return after that
 * space writes the line break that ends it alone. A list has no space of its own, so its style
 * writes that line break after it, as the style of a code block does. The space of a quote writes
 * the quote's mark on the empty line. So its style writes the line break after it too, and leaves
 * the space to each paragraph. The same line break ends a file. The quotes, dashes and ellipses of
 * the files stay as they are.
 */
import { findFormatFile } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { setDesign } from '../compile/format-edit.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { Project } from './project.ts';

/** What a block's style writes after its text: the line break that ends it. */
const BLOCK_END = '\n';

/**
 * Gives a new project's compile format the settings that write a folder of Markdown files again with
 * the empty lines that they had: a single return between its sections, and a line break after each
 * list and each quote. The format writes curly quotes, dashes and ellipses as the text has them. It changes the format that the project compiles with, and writes nothing.
 *
 * @param project - The project, before any file comes in.
 * @returns The format, for the save of the project to write.
 * @throws Error When the project has no compile format, or the read of its file fails.
 *
 * @example
 * ```ts
 * addCustomField(project, TARGET_FILE_TITLE);
 * await saveProject(project, { formats: [await keepFileLines(project)] });
 * ```
 */
export async function keepFileLines(project: Project): Promise<FoundFormat> {
  const format = await findFormatFile(project);
  keepLinesIn(project, format);
  return format;
}

/**
 * Gives one compile format of a project those settings, as {@link keepFileLines} gives them to the
 * format that the project compiles with.
 */
export function keepLinesIn(project: Project, format: FoundFormat): void {
  const { styles, textSeparators } = readFormatDesign(format);
  const { bullet, numbered, quote } = styleRoles(project);
  setDesign(project, format, {
    removeSmartPunctuation: false,
    textSeparators: { ...textSeparators, before: 'Single', between: 'Single' },
    styles: styles.map((style) =>
      [bullet, numbered, quote].includes(style.name) ? { ...style, suffix: BLOCK_END } : style,
    ),
  });
  delete format.model.styles?.find(({ name }) => name === quote)?.format;
}
