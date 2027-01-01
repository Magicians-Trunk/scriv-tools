/**
 * The styles that a document's text uses and the project's list of styles does not have, such as after a
 * merge of the project's files by a tool that merges each file by itself.
 */
import { styleName } from '../project/project.ts';
import type { MarkupInput } from './resolve-markup.ts';

/** A style that a document's text uses, and the project's list of styles does not have. */
export interface UnlistedStyle {
  /** The style's ID, which is all that a document says of it. */
  id: string;
  /** The included document that uses it, by binder ID, when it is in one. */
  included?: string | undefined;
}

/**
 * The name of the style with an ID, or an empty one where the list of styles does not have it. The
 * input's `unlistedStyles` takes such a style.
 */
export function usedStyleName(
  id: string | undefined,
  {
    project,
    unlistedStyles,
    included,
  }: Pick<MarkupInput, 'project' | 'unlistedStyles' | 'included'>,
): string {
  if (id !== undefined && !project.styles.some((style) => style.id === id)) {
    unlistedStyles?.push({ id, included });
  }
  return styleName(project, id);
}
