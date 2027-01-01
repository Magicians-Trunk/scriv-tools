/** What an uncompile reads of a model for the style of text that comes in. */
import { tightStyles } from '../document/paragraph-spacing.ts';
import { endsLists } from '../markdown/compile-writing.ts';
import { styleFitsIn } from '../markdown/style-fits.ts';
import type { StyleFits } from '../markdown/style-fits.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** The Source step's settings for the style of text, with `fitting` as this run gives it. */
export function fitsFor(
  { order, format, project }: Pick<ScrivenerModel, 'order' | 'format' | 'project'>,
  marked: ReadonlySet<string>,
  fitting: boolean | undefined,
): StyleFits {
  const fits = styleFitsIn(order?.source, {
    marked,
    tight: tightStyles(format),
    endsLists: format.paragraphSpacing && endsLists(format, styleRoles(project)),
  });
  return fitting === undefined ? fits : { ...fits, fitting };
}
