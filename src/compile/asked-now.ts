/**
 * What the project and the files have now of what a change set asks about. The ID of each choice
 * holds it, so an ID that a person got before a later edit no longer works.
 */
import { indexBinder } from '../project/project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ChangeSet, UncompiledChange, WordLinks } from './change-set.ts';
import { ownerOf } from './compiled-changes.ts';
import { sealOf } from './item-compile.ts';
import type { NoMapBack } from './no-map-back.ts';

/** What the project has of an item now. */
export interface ItemNow {
  /** The seal of its title, text, notes and synopsis. */
  seal: string;
  /** Whether any of them differs from the last commit. */
  isAhead: boolean;
}

/** What a change set's choices are about, as it is now. */
export interface AskedNow {
  /** Each item that a choice can act on, by its binder ID, where the project holds it. */
  items: ReadonlyMap<string, ItemNow>;
  /** The text of each compiled file, by its path now, where the places of its changes count. */
  texts: ReadonlyMap<string, string>;
  /** The compile of each file at the last commit, by its path now, where the old places count. */
  compiled: ReadonlyMap<string, string>;
}

/** The changes of a file that wait for a reason, as `isAbout` tells it. */
export const changesAbout = (
  { files }: Pick<ChangeSet, 'files'>,
  file: string,
  isAbout: (reason: NoMapBack) => boolean,
): UncompiledChange[] =>
  files
    .filter((each) => each.file === file)
    .flatMap(({ changes }) => changes.filter(({ noMapBack = [] }) => noMapBack.some(isAbout)));

/** The items that some changes belong to, each once. */
export const ownersOf = (changes: readonly UncompiledChange[]): string[] => [
  ...new Set(changes.flatMap(({ part }) => ownerOf(part) ?? [])),
];

/** The seal of what a project has of an item, or none where it holds none. */
async function itemSeal(
  { documents }: ScrivenerModel,
  byId: ReturnType<typeof indexBinder>['byId'],
  id: string,
): Promise<string | undefined> {
  const item = byId.get(id);
  if (item === undefined) {
    return undefined;
  }
  const { text, synopsis } = documents.promises;
  const held = [await text(id), await text(id, 'notes'), await synopsis(id)];
  return sealOf([item.title ?? '', ...held]);
}

/** The items that held the links that wait for an answer. */
const linksAsked = ({ items, kept, unsure }: WordLinks): string[] =>
  [...kept.keys(), ...unsure.keys()].map((number) => items.get(number)!);

/** Every item that a choice of a change set can act on, each once. */
function itemsAsked({ files, unsureHeadings, unsureComments, wordLinks }: ChangeSet): Set<string> {
  const waiting = files.flatMap(({ changes }) =>
    changes.filter(({ noMapBack, section }) => noMapBack !== undefined || section !== undefined),
  );
  const reasons = waiting.flatMap(({ noMapBack = [] }) => noMapBack);
  return new Set([
    ...ownersOf(waiting),
    ...reasons.flatMap((reason) => (reason.reason === 'section-gone' ? [reason.item] : [])),
    ...reasons.flatMap((reason) => (reason.reason === 'several-styles' ? [reason.in] : [])),
    ...unsureHeadings.map((heading) => heading.in),
    ...unsureComments.flatMap(({ item, holders }) => [item, ...holders]),
    ...(wordLinks === undefined ? [] : linksAsked(wordLinks)),
  ]);
}

/**
 * What the project and the files have now of what a change set asks about.
 *
 * @param set - The change set.
 * @param committed - The project at the last commit.
 * @param project - The project now.
 * @param files - The text of each compiled file and its last compile, by its path now.
 */
export async function askedNow(
  set: ChangeSet,
  committed: ScrivenerModel,
  project: ScrivenerModel,
  { texts, compiled }: Omit<AskedNow, 'items'>,
): Promise<AskedNow> {
  const was = indexBinder(committed.project.binder).byId;
  const now = indexBinder(project.project.binder).byId;
  const items = new Map<string, ItemNow>();
  const asked = [...itemsAsked(set), ...set.ties.map(({ rename }) => rename.item)];
  for (const id of new Set(asked)) {
    const seal = await itemSeal(project, now, id);
    if (seal !== undefined) {
      items.set(id, { seal, isAhead: seal !== (await itemSeal(committed, was, id)) });
    }
  }
  return { items, texts, compiled };
}
