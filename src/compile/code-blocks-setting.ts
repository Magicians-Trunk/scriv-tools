/**
 * MultiMarkdown's code blocks setting on a style with a code fence. The setting puts a tab before
 * each line of its style, the fence's too. So Markdown would read the fence as code in an indented
 * block.
 */
import type { FoundFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import type { FormatDesign, StyleDesign } from './format-design.ts';
import { setDesign } from './format-edit.ts';
import { giveLanguageStyles, hasFenceLine, opensFence } from '../markdown/fence-languages.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { Project } from '../project/project.ts';

/** A format's code blocks style, when it opens a code fence. */
function fencedCodeBlocks({ styles, codeBlockStyle }: FormatDesign) {
  const code = styles.find(({ id }) => id === codeBlockStyle);
  return code && opensFence(code.prefix) ? code : undefined;
}

/**
 * Takes a format's code blocks setting off when its style opens a code fence, unless the style had
 * that fence in the design a change started from.
 *
 * @returns The fenced style, when it took the setting off.
 */
function takeSettingOff(
  project: Project,
  found: FoundFormat,
  was?: FormatDesign,
): StyleDesign | undefined {
  const code = fencedCodeBlocks(readFormatDesign(found));
  if (!code || (was !== undefined && fencedCodeBlocks(was)?.id === code.id)) {
    return undefined;
  }
  setDesign(project, found, { codeBlockStyle: '' });
  return code;
}

/** Why the code blocks setting turns a fence into code. */
const TAB_BEFORE_FENCE = 'That setting puts a tab before each line, which turns a fence into code.';

/**
 * Takes a format's code blocks setting off when its style opens a code fence. Given the design a
 * change started from, it leaves a format whose code blocks style had that fence before the change,
 * so a change to another setting leaves it as it was.
 *
 * @returns What the person should know, when it took the setting off.
 */
export function unfenceCodeBlocks(
  project: Project,
  found: FoundFormat,
  was?: FormatDesign,
): string | undefined {
  const code = takeSettingOff(project, found, was);
  return code === undefined
    ? undefined
    : `The compile format "${found.name}" fences its "${code.name}" style, so the format's code blocks setting is now off. ${TAB_BEFORE_FENCE}`;
}

/**
 * Takes the code blocks setting off for one compile, in a format of the project or a file, when its
 * code blocks style opens a code fence on a line of its own. A tab before that line would make
 * Markdown read the fence as code. A fence with no line break after it has the code on the fence's
 * line, so no fence line comes before the code. The compile then writes the tab, as Scrivener does.
 * It reads the format as the compile does, not as a design, so a format the compile stops on stops
 * with the compile's own reason. The compile does not write the format, so its file stays as it is.
 *
 * @returns What the person should know, when it took the setting off.
 */
export function unfenceForCompile({ name, file, model }: FoundFormat): string | undefined {
  const { mmd, styles = [] } = model;
  const code = styles.find(({ id }) => id !== undefined && id === mmd?.codeBlockStyleId);
  if (!code || !hasFenceLine(code.prefix ?? '')) {
    return undefined;
  }
  delete mmd!.codeBlockStyleId;
  return `The compile format "${name}" fences its "${code.name}" style, so this compile turns the format's code blocks setting off. ${TAB_BEFORE_FENCE} The file ${file} stays as it is.`;
}

/**
 * Fits a format that comes into the project, by an import or a copy, to the project's code blocks.
 * It takes the format's code blocks setting off when its style opens a code fence. Then it gives the
 * format a style for each of the project's languages, as {@link giveLanguageStyles} does. The order
 * matters: a format whose code blocks setting is off can take a language after its fence.
 *
 * @param project - The project.
 * @param found - The format that comes in.
 * @param roles - Which style is for code blocks, and which are for languages.
 * @param onWarning - Hears when it takes the setting off, and why the format's code blocks take no
 * language when it lacks a language's style.
 */
export function fitCodeBlocks(
  project: Project,
  found: FoundFormat,
  roles: StyleRoles,
  onWarning?: (warning: string) => void,
): void {
  for (const warning of [
    unfenceCodeBlocks(project, found),
    giveLanguageStyles(project, found, roles),
  ]) {
    if (warning !== undefined) {
      onWarning?.(warning);
    }
  }
}
