/**
 * The compile group that a project keeps: the one that Scrivener's compile panel showed last, which
 * the next compile starts from.
 */
import type { Project } from '../project/project.ts';
import { newProjectContent } from './compile-choices.ts';
import type { CompileGroup } from './compile-group.ts';
import { compileFile, SELECTION_TYPE } from './compile-settings.ts';

/**
 * The compile group that a project keeps, or none for the Draft folder, for which it holds nothing.
 * The current selection comes with no items, since the binder has them.
 *
 * @param project - The project.
 */
export function readKeptGroup(project: Project): CompileGroup | undefined {
  const kept = project.compileSettings?.projectSettings.content?.group;
  switch (kept?.type) {
    case 'BinderItem':
      return { kind: 'container', id: kept.id };
    case 'Collection':
      return { kind: 'collection', id: kept.id };
    case SELECTION_TYPE:
      return { kind: 'selection', ids: [] };
    default:
      return undefined;
  }
}

/** A group as the settings file holds it. */
function writtenGroup(group: Exclude<CompileGroup, { kind: 'draft' }>) {
  if (group.kind === 'selection') {
    return { type: SELECTION_TYPE, id: '' };
  }
  return { type: group.kind === 'container' ? 'BinderItem' : 'Collection', id: group.id };
}

/**
 * Keeps a compile group in a project, or none. The Draft folder is none, as in Scrivener's file. The
 * rest of the compile settings stays.
 *
 * @param project - The project, changed in place.
 * @param group - The group.
 */
export async function setKeptGroup(
  project: Project,
  group: CompileGroup | undefined,
): Promise<void> {
  const settings = compileFile(project).projectSettings;
  if (group === undefined || group.kind === 'draft') {
    delete settings.content?.group;
    return;
  }
  settings.content ??= await newProjectContent();
  settings.content.group = writtenGroup(group);
}
