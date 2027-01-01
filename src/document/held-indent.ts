/** The indent of a block that a list item holds, where the compile's lists go in by their marks. */
import { heldStyle, LEVEL_COLUMNS, reindented } from '../markdown/held-styles.ts';
import { columnsUnder } from './list-items.ts';
import type { ListCount } from './list-items.ts';
import { isEvenIndent } from './markdown-style.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import type { NamedStyle } from './paragraph-styles.ts';

/**
 * A style as it writes the text of a block that a list item holds: as far in as an item under that one.
 * An item that is raw markup has no count, so its level goes in as Scrivener writes one. Any other style, and each one where a level goes in as Scrivener writes it, stays as it is.
 *
 * @param named - The style.
 * @param listLevels - How the items before the text have counted, from the outer level.
 * @param markdown - How the compile writes the marks of lists.
 */
export function heldColumns(
  named: NamedStyle,
  listLevels: readonly ListCount[],
  markdown: MarkdownStyle = {},
): NamedStyle {
  const { level } = heldStyle(named.name) ?? {};
  if (level === undefined || isEvenIndent(markdown)) {
    return named;
  }
  const above = listLevels.slice(0, level);
  const columns = columnsUnder(above, markdown) + LEVEL_COLUMNS * (level - above.length);
  return { ...named, style: reindented(named.style, level, columns) };
}
