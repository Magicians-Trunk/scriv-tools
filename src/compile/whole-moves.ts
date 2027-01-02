/** The runs of the uncompile until each move of words goes in whole, or stays out whole. */
import type { ScrivenerModel } from '../project/model.ts';
import { emptySet } from './change-set.ts';
import type { ChangeSet, UnsureMove } from './change-set.ts';
import type { UnsureComment } from './comment-changes.ts';
import { trashed } from './gone-sections.ts';
import { sameMove } from './moved-paragraphs.ts';
import type { HeldComments } from './held-comments.ts';
import type { NoMapBack } from './no-map-back.ts';
import { fileKey, halvesIn } from './other-halves.ts';
import type { HeldParts, PartTexts } from './other-halves.ts';
import { nameTakers } from './section-takers.ts';

/** A new change set with the files of `set` that moved, came and went, where `held` stays out. */
function withHeld({ moved, newFiles, gone }: ChangeSet, held: HeldParts): ChangeSet {
  const refused = (file: string) => {
    const why = held.get(fileKey(file));
    return why === undefined ? {} : { noMapBack: why };
  };
  return {
    ...emptySet(),
    moved,
    newFiles: newFiles.map((each) => ({ ...each, ...refused(each.file) })),
    gone: gone.map((each) => ({ ...each, ...refused(each.file) })),
  };
}

/**
 * The change set with the subdocuments of the items that move to the Trash, which none of them is,
 * moved out. One move to the Trash of them all lifts each subdocument out past every item above it
 * that goes.
 */
function withMoves(set: ChangeSet, project: ScrivenerModel): ChangeSet {
  const toTrash = set.gone.filter(({ noMapBack }) => noMapBack === undefined);
  const { moves } = trashed(project.project.binder, new Set(toTrash.flatMap(({ items }) => items)));
  for (const gone of toTrash) {
    gone.moves = moves.filter(({ from }) => gone.items.includes(from)).map(({ move }) => move);
  }
  return set;
}

/** Adds the comments that a run asks of. One that an earlier run asked of takes the new places in. */
function askEach(asked: UnsureComment[], unsure: readonly UnsureComment[]): void {
  for (const each of unsure) {
    const { item, id, nth, places, holders } = each;
    const before = asked.find((one) => one.item === item && one.id === id && one.nth === nth);
    if (before === undefined) {
      asked.push({ ...each, places: [...places], holders: [...holders] });
      continue;
    }
    const known = new Set(before.places.map(({ spot }) => spot));
    before.places.push(...places.filter(({ spot }) => !known.has(spot)));
    before.holders = [...new Set([...before.holders, ...holders])];
  }
}

/** What holds more parts out of a change set whose moves are whole. */
interface Holds {
  /** The parts to hold out for a comment that has no sure place. */
  comments: (found: ChangeSet) => Promise<HeldComments>;
  /** The parts to hold out of an item that would have other words than the file. */
  astray: (found: ChangeSet) => Promise<ReadonlyMap<string, NoMapBack[]>>;
}

/**
 * The change set of the files, where each move of words between two parts goes in whole or stays
 * out whole. Each run holds more parts than the one before it.
 *
 * @param set - The files that moved, came and went.
 * @param project - The project now.
 * @param texts - The files that the change set is made from.
 * @param run - Puts the changes of each file into a new change set, without the parts it is given.
 * @param holds - Give the parts to hold out of a change set that the moves are whole in.
 */
export async function wholeMoves(
  set: ChangeSet,
  project: ScrivenerModel,
  texts: PartTexts,
  run: (found: ChangeSet, stay: HeldParts) => Promise<void>,
  { comments, astray }: Holds,
): Promise<ChangeSet> {
  const stay = new Map<string, NoMapBack[]>();
  const pairs: UnsureMove[] = [];
  const asked: UnsureComment[] = [];
  for (;;) {
    const found = withHeld(set, stay);
    await run(found, stay);
    const halves = halvesIn(found, texts);
    const isNew = ([key]: [string, NoMapBack[]]) => !stay.has(key);
    const ofHalves = [...halves.held].filter(isNew);
    // A half that stays out can take a place away, so the comments come once the halves are whole.
    const placed = ofHalves.length === 0 ? await comments(found) : undefined;
    const ofComments = [...(placed?.held ?? [])].filter(isNew);
    // The project compiles again only for a change set that nothing else holds a part out of.
    const isSettled = ofHalves.length === 0 && ofComments.length === 0;
    const ofWords = isSettled ? [...(await astray(found))].filter(isNew) : [];
    const more = [...ofHalves, ...ofComments, ...ofWords];
    askEach(asked, placed?.unsure ?? []);
    if (more.length === 0) {
      found.unsureComments.push(...asked);
      found.unsureMoves.push(...pairs);
      nameTakers(found, project, texts);
      return withMoves(found, project);
    }
    for (const [key, why] of more) {
      stay.set(key, why);
    }
    pairs.push(...halves.unsure.filter((pair) => !pairs.some((each) => sameMove(each, pair))));
  }
}
