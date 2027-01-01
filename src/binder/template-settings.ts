/**
 * The project's Templates folder, and the document template that a folder's new subdocuments come
 * from, as Scrivener sets them.
 */
import { z } from 'zod';
import type { BinderItem, BinderItemType } from './binder-item.ts';
import { SelectorError } from './selector.ts';
import { binderTitle, flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** The schema of what changes of the templates an item takes part in. Left out stays. */
export const templateChangeSchema = z.object({
  /** Whether the item is the project's Templates folder. `false` clears it if it is. */
  templatesFolder: z.boolean().optional(),
  /** The template that its new subdocuments come from. `null` makes them plain text again. */
  defaultTemplate: z.custom<BinderItem>().nullable().optional(),
});

/** What changes of the templates an item takes part in. See `templateChangeSchema`. */
export type TemplateChange = z.infer<typeof templateChangeSchema>;

/**
 * A default template that a change cannot set: the error is about the template `defaultTemplate`
 * names, not the item that the change sets it on.
 */
export class DefaultTemplateError extends SelectorError {
  constructor(message: string) {
    super(message);
    this.name = 'DefaultTemplateError';
  }
}

/** The kinds of folder that take a default template: folders, the Draft and Research among them. */
const FOLDERS: readonly BinderItemType[] = ['Folder', 'DraftFolder', 'ResearchFolder'];

/**
 * Whether an item takes a default template: any group, which is a folder or a text with items under
 * it.
 */
const takesDefault = (item: BinderItem) =>
  FOLDERS.includes(item.type) || (item.type === 'Text' && item.children.length > 0);

const named = (item: BinderItem) => `"${binderTitle(item) ?? item.id}"`;

/** Whether `item` is `under` or beneath it. */
const within = (under: BinderItem, item: BinderItem) => flatten([under]).includes(item);

/** Makes a folder outside the Draft and the Trash the Templates folder, or stops. */
function makeTemplatesFolder(project: Pick<Project, 'binder'>, item: BinderItem): void {
  if (item.type.endsWith('Folder') && item.type !== 'Folder') {
    throw new SelectorError(
      `The Templates folder is a folder added to the binder, not ${named(item)}.`,
    );
  }
  if (item.type !== 'Folder') {
    throw new SelectorError(
      `The Templates folder must be a folder, and ${named(item)} is not one.`,
    );
  }
  if (project.binder.some((top) => top.type === 'DraftFolder' && within(top, item))) {
    throw new SelectorError(
      `The Templates folder must be outside the Draft, and ${named(item)} is in it.`,
    );
  }
  if (project.binder.some((top) => top.type === 'TrashFolder' && within(top, item))) {
    throw new SelectorError(
      `The Templates folder must be outside the Trash, and ${named(item)} is in it.`,
    );
  }
}

/**
 * The ID of a template inside the project's Templates folder.
 *
 * @param project - The project that the item is in.
 * @param template - The item to use as a template.
 * @returns The item's binder ID.
 * @throws {@link DefaultTemplateError} When the project has no Templates folder, or the item is not
 *   in it.
 */
export function templateId(
  project: Pick<Project, 'binder' | 'templateFolderId'>,
  template: BinderItem,
): string {
  const folder = flatten(project.binder).find(({ id }) => id === project.templateFolderId);
  if (!folder) {
    throw new DefaultTemplateError('The project has no Templates folder.');
  }
  if (template === folder || !within(folder, template)) {
    throw new DefaultTemplateError(`${named(template)} is not a template in ${named(folder)}.`);
  }
  return template.id;
}

/**
 * Sets the project's Templates folder and an item's default subdocument template. The Templates
 * folder is a folder outside the Draft, and a project has one at most. A default template goes on
 * a group, which is a folder or a text with items under it, and is an item inside the Templates
 * folder.
 *
 * @param project - The project the item is in.
 * @param item - The item to change.
 * @param change - What changes.
 * @throws {@link DefaultTemplateError} When the template is not one in the Templates folder.
 * @throws {@link SelectorError} When the item is not one these settings take.
 *
 * @example
 * ```ts
 * setTemplates(project, templates, { templatesFolder: true });
 * setTemplates(project, characters, { defaultTemplate: sketch });
 * ```
 */
export function setTemplates(
  project: Pick<Project, 'binder' | 'templateFolderId'>,
  item: BinderItem,
  { templatesFolder, defaultTemplate }: TemplateChange,
): void {
  if (templatesFolder) {
    makeTemplatesFolder(project, item);
    project.templateFolderId = item.id;
  } else if (templatesFolder === false && project.templateFolderId === item.id) {
    delete project.templateFolderId;
  }
  if (defaultTemplate === undefined) {
    return;
  }
  if (!takesDefault(item)) {
    throw new SelectorError(
      `A default template goes on a folder or a text with items under it, and ${named(item)} is neither.`,
    );
  }
  if (defaultTemplate === null) {
    delete item.defaultChildTemplateId;
  } else {
    item.defaultChildTemplateId = templateId(project, defaultTemplate);
  }
}
