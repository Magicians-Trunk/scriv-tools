/** The styles that an edit in a list needs for the blocks that list items hold. */
import type { FoundFormat } from '../compile/compile-format.ts';
import { addMissingStyles } from '../compile/format-manage.ts';
import type { Project } from '../project/project.ts';
import { addFencedStyles } from './code-languages.ts';
import { isLastUsed, readFormats } from './fence-languages.ts';
import { FENCE_LINE, fenceLineStyle } from './fence-words.ts';
import { addHeldFormats, addHeldStyles, withLikes } from './held-formats.ts';
import { heldStyle } from './held-styles.ts';
import type { StyleRoles } from './style-mapping.ts';

/**
 * Gives the project the style of what a fence says outside a list, which code that leaves its list
 * needs, and gives its formats the style of such code. A project that has the style gets nothing.
 */
async function addFenceLine(
  project: Project,
  names: readonly string[],
  roles: StyleRoles,
): Promise<FoundFormat[]> {
  if (!names.includes(FENCE_LINE) || project.styles.some(({ name }) => name === FENCE_LINE)) {
    return [];
  }
  const added = await addFencedStyles(project, [fenceLineStyle(roles)], roles);
  return 'refused' in added ? [] : added.formats;
}

/**
 * Gives the project each of these styles of blocks in list items that it does not have, as an ingest
 * does, and gives each of its compile formats the same. Code that leaves its list takes the style for
 * what its fence says there. Any other name adds nothing.
 *
 * @param project - The project, whose styles change.
 * @param names - The names of the styles that some text is in.
 * @param roles - Which style means what.
 * @returns The formats that changed, which the caller saves.
 */
export async function addListBlockStyles(
  project: Project,
  names: readonly string[],
  roles: StyleRoles,
): Promise<FoundFormat[]> {
  const fenced = await addFenceLine(project, names, roles);
  const isHeld = (name: string) => project.styles.some((style) => style.name === name);
  const wanted = names.filter((name) => heldStyle(name) !== undefined && !isHeld(name));
  if (wanted.length === 0) {
    return fenced;
  }
  addMissingStyles(project, withLikes(wanted), roles);
  addHeldStyles(project, wanted);
  const { read } = await readFormats(project, isLastUsed(project));
  // A format that took the style of a fence goes on from there.
  const formats = read.map((each) => fenced.find(({ file }) => file === each.file) ?? each);
  return [...new Set([...fenced, ...addHeldFormats(formats, wanted)])];
}
