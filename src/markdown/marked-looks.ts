/** The styles whose bold or italic look a compile writes as Markdown's marks. */
import type { ScrivenerModel } from '../project/model.ts';
import { styleLook } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';

/** Whether a style has a bold or an italic look. */
function hasLook(style: ProjectStyle): boolean {
  const { bold, italic } = styleLook(style);
  return bold || italic;
}

/** The project's styles with a bold or italic look, where the compile writes that look as marks. */
export const looksMarked = ({ project, settings }: ScrivenerModel): Set<string> =>
  new Set(
    settings.text.richText === undefined
      ? []
      : project.styles.filter(hasLook).map(({ name }) => name),
  );
