/** The titles of an item's keywords, as the project lists them. */
import type { BinderItem } from '../binder/binder-item.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';

/** What joins the titles of an item's keywords, as Scrivener 3.5.2 writes a layout's metadata. */
export const KEYWORD_SEPARATOR = ', ';

/**
 * The titles of the item's keywords, in the item's own order. A keyword filed under another
 * goes by its own title. A keyword the project does not list has none.
 *
 * @param project - The project, which lists its keywords.
 * @param item - The item.
 * @returns The titles, none when the item has no keywords.
 */
export function keywordTitles(project: Project, item: BinderItem): string[] {
  const keywords = flatten(project.keywords ?? []);
  return item.keywords.flatMap((id) => {
    const keyword = keywords.find((each) => each.id === id);
    return keyword ? [keyword.title] : [];
  });
}
