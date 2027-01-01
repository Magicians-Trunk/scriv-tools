/**
 * The check that a second ingest takes only changes that compile back to what their file says. A
 * change that the project would compile otherwise comes back as a change at each later ingest of
 * the file. So the file's changes stay out, and the result says so.
 */
import * as path from 'pathe';
import { applyChangeSet } from '../compile/apply-change-set.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import { documentsWith } from '../compile/changed-model.ts';
import { withLineBreaks } from '../compile/section-breaks.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { changedAgain } from './held-files.ts';
import type { HeldFiles } from './held-files.ts';
import { misplacedWords } from './misplaced-words.ts';
import { movedWordsLine } from './held-words.ts';
import { withoutFiles } from './without-files.ts';

/** The model with the change set in it. The model itself stays as it is. */
export function withSet(model: ScrivenerModel, set: ChangeSet): ScrivenerModel {
  const { binder, styles } = model.project;
  const project = { ...model.project, binder: structuredClone(binder), styles: [...styles] };
  const changes = applyChangeSet({ project, documents: model.documents }, set, model.project);
  const documents = documentsWith(model.documents, {
    text: (id, part = 'content') => changes.get(id)?.[part],
    synopsis: (id) => changes.get(id)?.synopsis,
  });
  return { ...model, project, documents };
}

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
  const misplaced = new Map<string, string[]>();
  for (const file of taken) {
    // The words of a file with placeholders stand otherwise in its lines than in the compile.
    const words =
      again.has(file) || held.asWritten.has(file)
        ? []
        : misplacedWords(held.marked.get(file)!, held.changed.get(file)!, marked.get(file)!);
    if (words.length > 0) {
      misplaced.set(file, words);
    }
  }
  const out = new Set([...again, ...misplaced.keys()]);
  return {
    set: withoutFiles(set, out),
    left: [
      ...[...again].map(
        (file) =>
          `${path.relative(root, file)}: its changes stay out, since the project would compile them otherwise than the file says. So each later ingest would find a change.`,
      ),
      ...[...misplaced].map(([file, words]) => movedWordsLine(path.relative(root, file), words)),
    ],
    // A file whose changes stay out compiles as the project had it.
    compiled: new Map(
      [...marked].map(([file, each]) => [
        file,
        out.has(file) ? asItWas(file) : withLineBreaks(each),
      ]),
    ),
  };
}
