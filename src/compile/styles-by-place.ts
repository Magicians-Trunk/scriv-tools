/** The styles that Markdown gives by the place of a block in a list. */
import { isCodeStyle } from '../markdown/code-styles.ts';
import { heldStyle } from '../markdown/held-styles.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';

/**
 * Whether Markdown gives a style by its place in a list: that of text, a quote or code in a list item. Its
 * text is an indent, which would cut the block from its list.
 */
export function isByPlace({ format, project }: ScrivenerModel, style: string): boolean {
  const held = heldStyle(style);
  return (
    held !== undefined &&
    (held.of === undefined ||
      held.of === format.blockQuoteStyle ||
      isCodeStyle(held.of, styleRoles(project)))
  );
}
