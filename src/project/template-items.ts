/**
 * New items made from the project's document templates, as Scrivener's New From Template makes
 * them: a copy of a template in the Templates folder, with the items under it, put where a new item
 * goes. The copy is a new item, with no tie to its template. A folder can name the template its new
 * texts start from.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { BinderPlace } from '../binder/binder-place.ts';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { dateStamp } from '../xml/dates.ts';
import { copyItems } from './copy-items.ts';
import { pasteItems } from './paste-items.ts';
import { ancestorsOf, binderTitle, findItem, flatten, indexBinder } from './project.ts';
import type { Project } from './project.ts';
import type { ItemDocumentsChange } from './save-types.ts';

/** A new item made from a template: its ID, and what to save of its documents and those under it. */
export interface FromTemplate {
  /** The new item's ID. */
  id: string;
  /** Each copy's text, notes and synopsis, for `saveProject`, which indexes them. */
  documents: Map<string, ItemDocumentsChange>;
  /** The path of each file of the copies that it wrote. */
  written: string[];
}

/**
 * The project's Templates folder, as it holds its templates: none when the project names none, or
 * names an item its binder no longer has.
 *
 * @param project - The project.
 * @returns The folder, its templates under it in the binder's order.
 */
export function templatesFolder(project: Pick<Project, 'binder' | 'templateFolderId'>) {
  const { templateFolderId } = project;
  return flatten(project.binder).find(({ id }) => id === templateFolderId);
}

/** A template in the Templates folder, by its ID: none when it is not one, or there is no folder. */
function templateOf(project: Pick<Project, 'binder' | 'templateFolderId'>, id: string) {
  const folder = templatesFolder(project);
  return folder && flatten(folder.children).find((item) => item.id === id);
}

/**
 * The template a new text in a group starts as a copy of, as Scrivener's default template for
 * subdocuments makes it. A group is a folder or a text with items under it. It is the one the group
 * names, or else the one the nearest group above it names. A default cascades into every group
 * under it. The nearest that names one decides: when what it names is no longer a template in the
 * Templates folder, the new text is a plain one.
 *
 * @param project - The project.
 * @param folder - The group the new text goes in. None for the root level, which has no default.
 * @returns The template, or none for a plain text.
 */
export function defaultTemplateFor(
  project: Pick<Project, 'binder' | 'templateFolderId'>,
  folder: BinderItem | undefined,
): BinderItem | undefined {
  if (!folder) {
    return undefined;
  }
  const chain = [...ancestorsOf(indexBinder(project.binder), folder), folder];
  const setter = chain.findLast(({ defaultChildTemplateId }) => defaultChildTemplateId);
  return setter && templateOf(project, setter.defaultChildTemplateId!);
}

/** A snapshot file of an item's, which a copy from a template leaves behind. */
const SNAPSHOT = /^Snapshots\//u;

/**
 * Makes a new item from a template in the project's Templates folder, as New From Template does: a
 * copy of it, with the items under it, at a place. The copy takes nearly everything of the
 * template's, as Documents > Duplicate does (6.3.4, Moving and Copying Things Around; 7.5, Document
 * Templates): its text and the words chosen in it, notes, synopsis, metadata, keywords, icon,
 * bookmarks, compile settings and the template its own new subdocuments start from (7.5.2,
 * Cascading Default Templates). Links and bookmarks between the items copied point at the copies.
 * Those to other items stay. The copy leaves its snapshots behind (7.5, Document Templates), and
 * each copy takes now as its creation date. What it changes is in the project's model and files. It
 * gives back the copies' documents for the save that follows.
 *
 * @param project - The project, changed in place.
 * @param template - The template's binder ID.
 * @param where - Where the new item goes.
 * @param now - The copies' creation date.
 * @returns The new item, and its documents.
 * @throws {@link EditError} When the project has no Templates folder, the item is not a template in
 *   it, or the place is not there. It changes nothing then.
 *
 * @example
 * ```ts
 * const { id, documents } = await newFromTemplate(project, sketch.id, { parent: characters });
 * await saveProject(project, { documents });
 * ```
 */
export async function newFromTemplate(
  project: Project,
  template: string,
  where: BinderPlace,
  now = new Date(),
): Promise<FromTemplate> {
  const folder = templatesFolder(project);
  if (!folder) {
    throw new NotFoundError('Templates folder', 'The project has no Templates folder.');
  }
  const index = indexBinder(project.binder);
  const item = index.byId.has(template) ? findItem(index, template) : undefined;
  if (!item || item === folder || !flatten([folder]).includes(item)) {
    throw new EditError(
      `No template in "${binderTitle(folder) ?? folder.id}" has the ID ${template}.`,
    );
  }
  const copied = await copyItems(project, [template]);
  const kept = { ...copied, files: copied.files.filter(([file]) => !SNAPSHOT.test(file)) };
  const { ids, documents, written } = await pasteItems(project, kept, where);
  const made = findItem(indexBinder(project.binder), ids[0]!);
  keepTemplatesOwn(flatten([item]), flatten([made]), dateStamp(now));
  return { id: made.id, documents, written };
}

/**
 * Gives each copy back what a copy from another project leaves behind but a template's copy keeps:
 * its bookmarks to items outside the copy, and its default subdocument template. Each copy takes
 * now as its creation date. `was` and `copies` are the template's items and their copies, in the
 * same order.
 */
function keepTemplatesOwn(was: BinderItem[], copies: BinderItem[], stamp: string) {
  const renamed = new Map(was.map(({ id }, at) => [id, copies[at]!.id]));
  copies.forEach((copy, at) => {
    const { bookmarks, defaultChildTemplateId } = was[at]!;
    copy.bookmarks = bookmarks.map((mark) => {
      const to = mark.binderId === undefined ? undefined : renamed.get(mark.binderId);
      return to === undefined ? { ...mark } : { ...mark, binderId: to };
    });
    if (defaultChildTemplateId !== undefined) {
      copy.defaultChildTemplateId = defaultChildTemplateId;
    }
    copy.created = stamp;
    copy.modified = stamp;
  });
}
