/**
 * Format > Style > Import Styles…: another project's stylesheet copied into this one's, matched by
 * name. A style that both have with the same formatting stays as it is. The import adds a style
 * that only the other has, under its own ID unless one of this project's styles has that ID. The
 * style keeps its keyboard shortcut only while no style here has it. For a style that both have
 * with other formatting, the person chooses: keep it, replace it, or add the other beside it under
 * a numbered name.
 */
import { newId } from './files.ts';
import type { Project } from './project.ts';
import { sampleInFont, styleFormat } from './project-styles.ts';
import type { ProjectStyle } from './project-styles.ts';
import { styleDetails } from './style-details.ts';

/** What becomes of a style both projects have with other formatting. */
export type ImportConflicts = 'keep' | 'replace' | 'add';

/** What an import would do, by the styles' names. */
export interface StylesImport {
  /** The styles only the other project has. */
  adding: string[];
  /** The styles both have, with other formatting. */
  differing: string[];
}

/** The name of a style's next style, in the stylesheet it is in. */
const nextName = (style: ProjectStyle, sheet: ProjectStyle[]) =>
  sheet.find(({ id }) => id === style.next)?.name;

/**
 * A style's formatting, as the import compares two stylesheets: its look, its tab stops and
 * character adornments, what font settings it changes, its lists, and its next style by name. A
 * sample with no font counts in the one that a save gives it. Its ID and its shortcut are the
 * stylesheet's own.
 */
export function formattingOf(style: ProjectStyle, sheet: ProjectStyle[]): string {
  return JSON.stringify({
    ...styleFormat({ ...style, format: sampleInFont(style.format) }),
    ...styleDetails(style),
    next: nextName(style, sheet),
    shortcut: undefined,
    fontChange: style.fontChange,
    lists: style.lists,
  });
}

/**
 * What an import of another project's styles would do: the styles it would add, and those both
 * projects have with other formatting, which the import asks the person about.
 *
 * @param project - The project the styles go into.
 * @param theirs - The other project's styles.
 */
export function stylesToImport(project: Project, theirs: ProjectStyle[]): StylesImport {
  const adding: string[] = [];
  const differing: string[] = [];
  for (const style of theirs) {
    const ours = project.styles.find(({ name }) => name === style.name);
    if (!ours) {
      adding.push(style.name);
    } else if (formattingOf(ours, project.styles) !== formattingOf(style, theirs)) {
      differing.push(style.name);
    }
  }
  return { adding, differing };
}

/** A name no style of the stylesheet has: the name, then 2, 3 and on after it. */
function freeName(sheet: ProjectStyle[], name: string) {
  let count = 2;
  while (sheet.some((style) => style.name === `${name} ${count}`)) {
    count += 1;
  }
  return `${name} ${count}`;
}

/** Another project's style, as a new one of this stylesheet. */
function adopted(sheet: ProjectStyle[], from: ProjectStyle, name: string): ProjectStyle {
  const { shortcut, ...made } = structuredClone(from);
  const taken = sheet.some(({ id }) => id === from.id);
  const free = shortcut !== undefined && !sheet.some((other) => other.shortcut === shortcut);
  return { ...made, name, id: taken ? newId() : from.id, ...(free ? { shortcut } : {}) };
}

/**
 * Imports another project's styles into this one's stylesheet. A style replaced keeps its own ID
 * and shortcut, so the text in it keeps it, and takes the other's formatting. Once all are in,
 * the import matches by name the style that each one brought in takes next.
 *
 * @param project - The project the styles go into.
 * @param theirs - The other project's styles.
 * @param conflicts - What becomes of the styles both have with other formatting.
 * @returns The names of the styles added or replaced, in the other stylesheet's order.
 */
export function importStyles(
  project: Project,
  theirs: ProjectStyle[],
  conflicts: ImportConflicts,
): string[] {
  const { adding, differing } = stylesToImport(project, theirs);
  const brought: [ProjectStyle, ProjectStyle][] = [];
  for (const style of theirs) {
    if (adding.includes(style.name)) {
      const made = adopted(project.styles, style, style.name);
      project.styles.push(made);
      brought.push([made, style]);
    } else if (differing.includes(style.name) && conflicts === 'add') {
      const made = adopted(project.styles, style, freeName(project.styles, style.name));
      project.styles.push(made);
      brought.push([made, style]);
    } else if (differing.includes(style.name) && conflicts === 'replace') {
      const ours = project.styles.find(({ name }) => name === style.name)!;
      const { id, shortcut } = ours;
      const { id: _theirId, shortcut: _theirShortcut, ...formatting } = structuredClone(style);
      for (const key of ['fontChange', 'box', 'next', 'lists'] as const) {
        delete ours[key];
      }
      Object.assign(ours, formatting, { id }, shortcut === undefined ? {} : { shortcut });
      brought.push([ours, style]);
    }
  }
  for (const [made, from] of brought) {
    const name = nextName(from, theirs);
    const next = project.styles.find((style) => style.name === name)?.id;
    if (next === undefined) {
      delete made.next;
    } else {
      made.next = next;
    }
  }
  return brought.map(([made]) => made.name);
}
