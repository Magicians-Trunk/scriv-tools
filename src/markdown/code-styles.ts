/** Which paragraph styles are for code, and which ones an ingest makes, also for blocks in list items. */
import { isFencedStyle } from './fence-languages.ts';
import { withLikes } from './held-formats.ts';
import { heldStyle } from './held-styles.ts';
import { isRawName } from './raw-names.ts';
import type { StyleRoles } from './style-mapping.ts';
import type { ProjectStyle } from '../project/project-styles.ts';

/** Whether a paragraph style is one for code, in a language or none. */
export function isCodeStyle(style: string | undefined, roles: StyleRoles): boolean {
  const own = heldStyle(style)?.of ?? style;
  return own !== undefined && (own === roles.code || isFencedStyle(own, roles));
}

/**
 * The styles among these that an ingest makes: those of code in a language, of blocks in list items, and
 * of raw markup.
 *
 * @param names - The names of the styles.
 * @param roles - Which style means what.
 * @param styles - The styles that the project had before. Raw markup in one of them is the person's.
 */
export const usedStyles = (
  names: readonly string[],
  roles: StyleRoles,
  styles: readonly Pick<ProjectStyle, 'name'>[],
): string[] =>
  withLikes(names).filter(
    (name) =>
      isFencedStyle(name, roles) ||
      heldStyle(name) !== undefined ||
      (isRawName(name) && !styles.some((style) => style.name === name)),
  );
