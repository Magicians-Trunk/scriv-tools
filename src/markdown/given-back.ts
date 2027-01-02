/**
 * The check that a second ingest takes only changes that compile back to what their file says. A
 * change that the project would compile otherwise comes back as a change at each later ingest of
 * the file. So the file's changes stay out, and the result says so.
 */
import * as path from 'pathe';
import type { ChangeSet } from '../compile/change-set.ts';
import { withLineBreaks } from '../compile/section-breaks.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { changedAgain } from './held-files.ts';
import type { HeldFiles } from './held-files.ts';
import { withSet } from '../compile/with-set.ts';
import { withoutFiles } from './without-files.ts';

/**
 * A change set without the changes of each file that the project would compile otherwise than
 * the file says, and why, with each file as the project compiles it then. A file with a change that
 * cannot map back comes back as a change anyway, so the check passes over it.
 *
 * @param compiling - The model that compiles the project, as the ingest read it.
 * @param set - The change set, as the word guard leaves it.
 * @param held - What the first read of the changed files found.
 * @param root - The folder that the paths of the files start from.
 * @param field - The custom field that holds each path.
 */
export async function givingBack(
  compiling: ScrivenerModel,
  set: ChangeSet,
  held: Pick<
    HeldFiles,
    'marked' | 'changed' | 'asWritten' | 'reading' | 'texts' | 'leftTexts' | 'frontsInPage'
  >,
  root: string,
  field: string,
): Promise<{ set: ChangeSet; left: string[]; compiled: Map<string, string> }> {
  const lost = new Set(
    set.files
      .filter(({ changes }) => changes.some(({ noMapBack }) => noMapBack !== undefined))
      .map(({ file }) => file),
  );
  const taken = new Set([...set.items, ...set.documents].map(({ file }) => file));
  // A file whose footnotes stay out compiles otherwise than it says, for the reason that it has.
  const isWhole = (file: string) => taken.has(file) && !lost.has(file) && !held.leftTexts.has(file);
  const texts = new Map([...held.texts].filter(([file]) => isWhole(file)));
  const asItWas = (file: string) => withLineBreaks(held.marked.get(file)!);
  if (taken.size === 0) {
    const compiled = new Map([...held.marked.keys()].map((file) => [file, asItWas(file)]));
    return { set, left: [], compiled };
  }
  const { again, marked } = await changedAgain(withSet(compiling, set), field, root, {
    ...held,
    texts,
  });
  return {
    set: withoutFiles(set, again),
    left: [...again].map(
      (file) =>
        `${path.relative(root, file)}: its changes stay out, since the project would compile them otherwise than the file says. So each later ingest would find a change.`,
    ),
    // A file whose changes stay out compiles as the project had it.
    compiled: new Map(
      [...marked].map(([file, each]) => [
        file,
        again.has(file) ? asItWas(file) : withLineBreaks(each),
      ]),
    ),
  };
}
