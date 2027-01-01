/** The placeholders whose words a link holds, where the project no longer has the link's item. */
import type { BinderIndex } from '../project/project.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { parsePlaceholders, placeholderText } from './placeholder-syntax.ts';
import type { Piece } from './placeholder-syntax.ts';

/** What finds an item by its binder ID. */
type ById = Pick<BinderIndex, 'byId'>;

/**
 * The item that the link on a placeholder goes to.
 *
 * @param index - The binder's index.
 * @param id - The binder ID that the link holds.
 * @param written - The placeholder, as the text writes it.
 * @returns The item.
 * @throws {@link UnsupportedError} When the project has no such item. The caller says what holds the link.
 */
export function linkedItem({ byId }: ById, id: string, written: string): BinderItem {
  const item = byId.get(id);
  if (!item) {
    throw new UnsupportedError(
      `${written} linked to an item that the project does not have (${id})`,
      'Link the placeholder to an item of the project, or take the link off it',
    );
  }
  return item;
}

/** Finds the item of each link on a placeholder, those inside another placeholder too. */
function findLinked(index: ById, text: BoundText, pieces: readonly Piece[]): void {
  for (const piece of pieces) {
    if (piece.kind === 'text' || piece.slashes === 1) {
      continue;
    }
    const id = text.itemAt(piece.start, piece.end);
    if (id !== undefined) {
      linkedItem(index, id, placeholderText(piece, { slashes: false }));
    }
    findLinked(index, text, piece.argument);
  }
}

/**
 * Checks each link on a placeholder in the text of a layout, before any section takes that text.
 *
 * @param index - The binder's index.
 * @param text - The text.
 * @throws {@link UnsupportedError} When the project does not have the item of one.
 */
export const checkLinked = (index: ById, text: BoundText): void =>
  findLinked(index, text, parsePlaceholders(text.text));
