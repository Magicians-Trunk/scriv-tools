/** The styles that mean each kind of Markdown, with those that stand for looks in a model's compile. */
import { formatLookStyles } from '../document/unwritten-looks.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { compiledRoles } from './style-mapping.ts';
import type { StyleRoles } from './style-mapping.ts';

/**
 * The roles for Markdown that the compile of a model writes, as `compiledRoles` gives them, with the
 * character styles that write the marks of bold, of italics, of both and of struck text. A compile
 * that converts rich text writes the marks of direct formatting itself, so it has none.
 */
export const writtenRoles = (
  model: Pick<ScrivenerModel, 'project' | 'format' | 'settings'>,
  roles: StyleRoles,
): StyleRoles => ({
  ...compiledRoles(model, roles),
  ...(model.settings.text.richText ? {} : { looks: formatLookStyles(model) }),
});
