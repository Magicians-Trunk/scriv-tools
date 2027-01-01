/**
 * The styles whose text the compile writes as it stands, as the writer's own markup. An editor
 * changes no mark in such text, such as a straight quote in HTML or front matter.
 */
import { CHARACTER, findFormatFile } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { StyleDesign } from '../compile/format-design.ts';
import { isFailedRead } from '../project/held-files.ts';
import type { Project } from '../project/project.ts';
import { isCodeStyle } from './code-styles.ts';
import type { StyleRoles } from './style-mapping.ts';

/** The styles whose text the compile writes as it stands. */
export interface VerbatimStyles {
  /** Their names, code styles left out. */
  names: readonly string[];
}

/** The styles of the format that a project compiles with, or none where the compile can't read it. */
async function formatStyles(project: Project): Promise<StyleDesign[]> {
  try {
    return readFormatDesign(await findFormatFile(project)).styles;
  } catch (error) {
    if (isFailedRead(error)) {
      throw error;
    }
    return [];
  }
}

/**
 * The project's styles that the format it compiles with treats as raw markup.
 *
 * @param project - The project.
 * @param roles - Which style means what in the project.
 * @returns The styles, or nothing where the project has none.
 * @throws Error What stopped a read of a format's file, as the files give it.
 */
export async function verbatimStyles(
  project: Project,
  roles: StyleRoles,
): Promise<VerbatimStyles | undefined> {
  if (!project.compileSettings) {
    return undefined;
  }
  const held = new Set(project.styles.map(({ name }) => name));
  const styles = (await formatStyles(project)).filter(
    ({ name, rawMarkup }) =>
      rawMarkup && held.has(name) && name !== roles.codeSpan && !isCodeStyle(name, roles),
  );
  return styles.length === 0 ? undefined : { names: styles.map(({ name }) => name) };
}

/**
 * Whether a list style of the format that a project compiles with ends in a line break, so that a list
 * ends at each change of its style.
 *
 * @param project - The project.
 * @param roles - Which style means what in the project.
 * @throws Error What stopped a read of a format's file, as the files give it.
 */
export async function listStylesEnd(
  project: Project,
  { bullet, numbered }: Pick<StyleRoles, 'bullet' | 'numbered'>,
): Promise<boolean> {
  return (
    project.compileSettings !== undefined &&
    (await formatStyles(project)).some(
      ({ name, suffix }) => (name === bullet || name === numbered) && suffix.endsWith('\n'),
    )
  );
}

/** The kind of alert that each style writes the first line of, such as `TIP`, by the style's name. */
export type AlertStyles = Readonly<Record<string, string>>;

/** What a style that writes an alert puts before its text: the line of its kind, and maybe a quote mark. */
const ALERT_PREFIX = /^> ?\[!(?<alert>[a-z]+)\][ \t]*\n(?:> ?)?$/i;

/**
 * The project's paragraph styles whose text the compile writes as an alert of GitHub's Markdown.
 *
 * @param project - The project.
 * @returns The styles, or nothing where the project has none.
 * @throws Error What stopped a read of a format's file, as the files give it.
 */
export async function alertStyles(project: Project): Promise<AlertStyles | undefined> {
  if (!project.compileSettings) {
    return undefined;
  }
  const held = new Set(project.styles.map(({ name }) => name));
  const alerts = (await formatStyles(project)).flatMap(({ name, prefix }) => {
    const alert = ALERT_PREFIX.exec(prefix)?.groups!.alert;
    return alert !== undefined && held.has(name) ? [[name, alert]] : [];
  });
  return alerts.length === 0 ? undefined : Object.fromEntries(alerts);
}

/** What the compile writes around the text of each character style, by the style's name. */
export type TaggedStyles = Readonly<
  Record<
    string,
    {
      /** What the compile writes before the text. */
      prefix: string;
      /** What the compile writes after the text. */
      suffix: string;
    }
  >
>;

/** What a placeholder starts with, whose text only the compile knows. */
const PLACEHOLDER = '<$';

/**
 * The project's character styles whose text the compile puts between marks that an editor of the
 * Markdown does not show, such as `<kbd>` and `</kbd>`.
 *
 * @param project - The project.
 * @param roles - Which style means what in the project. A style that stands for code or for a look
 *   shows by its marks, so it is not among them.
 * @returns The styles, or nothing where the project has none.
 * @throws Error What stopped a read of a format's file, as the files give it.
 */
export async function taggedStyles(
  project: Project,
  roles: Pick<StyleRoles, 'codeSpan' | 'looks'>,
): Promise<TaggedStyles | undefined> {
  if (!project.compileSettings) {
    return undefined;
  }
  const characters = new Set(
    project.styles.filter(({ type }) => type === CHARACTER).map(({ name }) => name),
  );
  const shown = new Set<string>([roles.codeSpan, ...Object.values(roles.looks ?? {})]);
  const tagged = (await formatStyles(project)).filter(
    ({ name, prefix, suffix, deleteText }) =>
      characters.has(name) &&
      !shown.has(name) &&
      !deleteText &&
      prefix + suffix !== '' &&
      !(prefix + suffix).includes(PLACEHOLDER),
  );
  return tagged.length === 0
    ? undefined
    : Object.fromEntries(tagged.map(({ name, prefix, suffix }) => [name, { prefix, suffix }]));
}
