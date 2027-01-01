/** The fixes that give the items of a compiled file another TargetFile. */
import * as path from 'pathe';
import type { FileMove } from '../git/file-likeness.ts';
import type { ChangeSet } from './change-set.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { SettingFix } from './setting-fixes.ts';

/** The TargetFile of a file's items set to a path, as a fix. */
export function targetFix(
  file: string,
  reason: NoMapBack,
  items: string[],
  value: string,
): SettingFix {
  return {
    file,
    reason,
    changes: [],
    change: { of: 'target-file', items, value },
    words: `Set the TargetFile of the file's items to "${value}".`,
  };
}

/**
 * The fixes of the TargetFiles: a moved file whose items name its folder, and a file that went where
 * one new file came. With more new files, `pairs` says by their texts which one it is, if any.
 */
export function targetFixes(
  { moved, gone, newFiles }: ChangeSet,
  output: string,
  pairs: readonly FileMove[],
): SettingFix[] {
  const folders = moved.flatMap(({ to, items }) =>
    items.flatMap((each) =>
      'targetFile' in each
        ? []
        : each.noMapBack.map((reason) =>
            targetFix(to, reason, [each.item], path.relative(output, to)),
          ),
    ),
  );
  const [only, ...more] = newFiles;
  const cameAs = (file: string) => {
    const to = pairs.find(({ from }) => from === file)?.to;
    return more.length === 0 ? only : newFiles.find((each) => each.file === to);
  };
  const paired = gone.flatMap(({ file, items, noMapBack = [] }) => {
    const came = items.length === 0 ? undefined : cameAs(file);
    return came === undefined
      ? []
      : noMapBack
          .filter(({ reason }) => reason === 'file-gone')
          .map((reason) => targetFix(file, reason, items, came.targetFile));
  });
  return [...folders, ...paired];
}
