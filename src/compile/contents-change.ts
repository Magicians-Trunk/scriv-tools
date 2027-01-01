/** A change of the project's Table of Contents settings. */
import { EditError } from '../edit/edit-pieces.ts';
import type { Project } from '../project/project.ts';
import { setCompileSetting } from './register/setting-write.ts';
import type { SettingLocation } from './register/setting-write.ts';
import type { ContentsSettings } from './table-of-contents.ts';

/** Where the project's compile settings hold its Table of Contents settings. */
const TOC = 'CompileSettings/ProjectSettings/Options/Ebook/TOC';

/** The Table of Contents settings that a change can give. */
export type ContentsChange = Partial<ContentsSettings>;

/** The settings that a change gives, each with where the file holds it. */
const PLACES = {
  generate: { id: 'table-of-contents/generate', at: `${TOC}/HTML@Generate` },
  depth: { id: 'table-of-contents/depth', at: `${TOC}@PandocDepth` },
  title: { id: 'table-of-contents/title', at: `${TOC}/HTML/Title` },
  flat: { id: 'table-of-contents/flat', at: `${TOC}@FlatNCX` },
  boldTopLevel: { id: 'table-of-contents/bold-top-level', at: `${TOC}/HTML@BoldTopLevel` },
} as const satisfies Record<keyof ContentsChange, SettingLocation>;

/** A value as the file writes it. */
const written = (value: boolean | number | string): string =>
  typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);

/** Whether the project's compile settings hold Table of Contents settings. */
export const hasContents = ({ compileSettings }: Project): boolean =>
  compileSettings?.projectSettings.options.ebook?.toc !== undefined;

/**
 * Changes the project's Table of Contents settings, which each format compiles with. What the change
 * leaves out stays.
 *
 * @param project - The project, changed in place.
 * @param changed - What changes.
 * @throws {@link EditError} When the project holds no Table of Contents settings.
 */
export function changeContents(project: Project, changed: ContentsChange): void {
  if (!hasContents(project)) {
    throw new EditError('The compile settings of the project have no Table of Contents settings.');
  }
  for (const key of ['generate', 'depth', 'title', 'flat', 'boldTopLevel'] as const) {
    const value = changed[key];
    if (value !== undefined) {
      setCompileSetting(project, PLACES[key], written(value));
    }
  }
}
