/** The uncompile of a folder that a project took in, for tests: what it says and does. */
import { applyChangeSet } from '../src/compile/apply-change-set.ts';
import { driftLines } from '../src/compile/drift-lines.ts';
import { driftReport } from '../src/compile/drift-report.ts';
import { languagesBack } from '../src/compile/languages-back.ts';
import { uncompile } from '../src/compile/uncompile.ts';
import type { UncompileInput } from '../src/compile/uncompile-input.ts';
import type { PlaceAnswers, PlacesLink } from '../src/markdown/followed-links.ts';
import type { TakesLinkOut } from '../src/markdown/kept-links.ts';
import { readTextAsync } from '../src/project/files.ts';
import { saveProject } from '../src/project/save.ts';
import { same } from '../src/rtf/rich-text.ts';
import { compiled, modelOf, put, ROOT } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** The change set of the folder, once each question on its links has an answer, as the command asks them. */
async function answeredSet(
  input: UncompileInput,
  takesLinkOut?: TakesLinkOut,
  placesLink?: PlacesLink,
) {
  const asked = new Set<number>();
  const linksTakenOut = new Set<number>();
  const linkPlaces = new Map<number, ReturnType<PlaceAnswers['get']>>();
  for (;;) {
    const set = await uncompile({ ...input, linksTakenOut, linkPlaces });
    const { kept, unsure } = set.wordLinks ?? { kept: new Map(), unsure: new Map() };
    const before = linksTakenOut.size;
    for (const [number, link] of kept) {
      if (!asked.has(number) && (await takesLinkOut?.(link))) {
        linksTakenOut.add(number);
      }
      asked.add(number);
    }
    if (linksTakenOut.size > before) {
      continue;
    }
    const next = [...unsure].find(([number]) => !linkPlaces.has(number));
    if (next === undefined || placesLink === undefined) {
      return set;
    }
    const [number, { link, places }] = next;
    linkPlaces.set(number, await placesLink(link, places));
  }
}

/**
 * What an uncompile of the folder with these files says and does, and the files compiled after it.
 * `standing` holds what the command says of conflicts, and of files that came, moved or went.
 * The project as git committed it is the project now, or `committed`, where it changed since.
 */
export async function uncompiled(
  project: Blank,
  texts: Record<string, string> = {},
  takesLinkOut?: TakesLinkOut,
  placesLink?: PlacesLink,
  committed: Blank = project,
) {
  await put(project, texts);
  const last = await modelOf(committed, 'GitHub');
  const model = await modelOf(project, 'GitHub');
  const input: UncompileInput = {
    committed: last,
    project: model,
    output: ROOT,
    read: (file) => readTextAsync(project.files.promises, file),
  };
  const set = await answeredSet(input, takesLinkOut, placesLink);
  const report = driftReport(set);
  const { changes, conflicts, linksLeft = [], linksOut = [] } = report;
  const { linksLeft: _left, linksOut: _out, ...rest } = report;
  const { binder } = model.project;
  const standing = await driftLines({ ...rest, changes: [] }, binder, model.documents.promises);
  const { formats, styles } = await languagesBack(model, set, last.project);
  const documents = applyChangeSet(model, set, last.project);
  model.project.styles.push(
    ...styles.filter(({ name }) => !model.project.styles.some((style) => style.name === name)),
  );
  let changedItems = 0;
  for (const [item, { content }] of documents) {
    changedItems += content && same(content, await model.documents.promises.text(item)) ? 0 : 1;
  }
  await saveProject(model.project, { documents, formats });
  return {
    leftOut: [...changes.flatMap(({ reasons = [] }) => reasons.slice(0, 1)), ...linksLeft],
    otherwise: changes.flatMap(({ otherwise = [] }) => otherwise),
    linksOut,
    standing,
    changedItems,
    conflicts,
    files: await compiled(project),
  };
}
