/** What the compile writes for a bar in the text of a table's cell. */
import type { Project } from '../project/project.ts';

/**
 * Whether a project's compile writes a bar in a table's cell as it stands, where Markdown ends the
 * cell. A compile that converts rich text and escapes special characters writes a backslash before it.
 *
 * @param project - The project.
 * @returns Whether it does. A project with no compile settings gives false.
 */
export function writesBarsAsTyped(project: Project): boolean {
  if (!project.compileSettings) {
    return false;
  }
  const { convertRichTextToMmd: converted } = project.compileSettings.projectSettings.options;
  return converted?.convert !== true || converted.doNotEscape === true;
}
