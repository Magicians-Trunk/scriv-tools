/**
 * The compile that an uncompile and an ingest compare files with. It is the compile that wrote them,
 * so its contents can't be ones that change with no change to the project.
 */
import type { ScrivenerModel } from '../project/model.ts';
import type { UnsupportedError } from '../project/unsupported.ts';
import { compileFiles } from './compile-files.ts';
import type { CompileGroup } from './compile-group.ts';
import { followsClock } from './compile-search.ts';
import type { SearchUse } from './compile-search.ts';
import { settingStop } from './register/setting-stop.ts';

/** The stop on contents that nothing gives again as the files had them. */
const passing = (setting: SearchUse | 'contents/filter-selection', why: string): UnsupportedError =>
  settingStop(
    setting,
    why,
    'Take the changes into the project by hand. Then choose other contents for the compile, or turn its filter off, commit the project, and compile again',
  );

/**
 * Stops where a compile now can take other documents than the compile that wrote the files, though
 * the project has no change: a filter on the current selection, and a search that counts back from
 * the time of the compile, such as `0d`.
 *
 * @param model - The project, with its compile settings.
 * @param group - The compile group. The Draft folder by default.
 * @throws {@link UnsupportedError} Which names the setting.
 */
export function stopOnPassingContents(
  { project, settings }: Pick<ScrivenerModel, 'project' | 'settings'>,
  group?: CompileGroup,
): void {
  const { filter } = settings;
  if (filter?.field === 'selection') {
    throw passing(
      'contents/filter-selection',
      'a contents filter on the current selection. The project keeps only the last selection, so nothing says which documents the files came from',
    );
  }
  const uses: [SearchUse, string | undefined][] = [
    ['contents/filter-search', filter?.field === 'collection' ? filter.value : undefined],
    ['contents/group-search', group?.kind === 'collection' ? group.id : undefined],
  ];
  for (const [use, id] of uses) {
    const held = project.collections.find((each) => each.id === id);
    if (held?.searchSettings && followsClock(held.searchSettings, project)) {
      throw passing(
        use,
        `the search "${held.title}" counts back from the time of the compile, and nothing says when the files were compiled`,
      );
    }
  }
}

/**
 * The files that a project compiles to, to compare the files of a folder with.
 *
 * @param model - The model that compiles the project.
 * @param field - The custom field that holds each path.
 * @returns The compile's files.
 * @throws {@link UnsupportedError} As `stopOnPassingContents` and the compile throw.
 */
export async function comparedFiles(
  model: ScrivenerModel,
  field: string,
): ReturnType<typeof compileFiles> {
  stopOnPassingContents(model);
  return await compileFiles(model, field);
}
