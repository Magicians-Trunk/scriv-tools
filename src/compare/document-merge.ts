/**
 * A three-way merge of a document, on the model: the edits from the base to each side, theirs
 * rebased over ours and made on ours. Different paragraphs both apply, and different words of one
 * paragraph. A change that both sides made is in ours already. The same words conflict.
 */
import { sidesInOneFont } from './one-font.ts';
import { documentFaces } from './paragraph-faces.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { withSharedBreaks } from './shared-breaks.ts';
import type { Run } from './break-regions.ts';
import { editsFrom, editsOn, makeEdits } from '../edit/document-edits.ts';
import type { DocumentText } from '../document/document.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import type { Sides } from './page-merge.ts';
import { alignLists, listRuns, partsLists } from '../edit/list-runs.ts';
import { leftAlone, rebaseOverText } from '../edit/text-rebase.ts';
import type { DocumentEdit } from '../edit/editable.ts';

/** The sides that a person can choose in a conflict. */
export const CHOSEN_SIDES = ['ours', 'theirs'] as const;

/**
 * What settles a conflict: a side, or `both`. `both` is for a paragraph that each side adds at one
 * place, with words of its own: theirs goes in beside ours. With it, theirs also goes in where it stands
 * in place of one that ours took away or changed. A split of one side goes in where the other side alone
 * typed. Any other conflict stays one with it.
 */
export type Choice = (typeof CHOSEN_SIDES)[number] | 'both';

/** The choice in a conflict. None leaves it a conflict, as ours has it. */
export type Choose = (conflict: EditConflict) => Choice | undefined;

/** A document merged: the result, and what stays in conflict. */
export interface MergedDocument {
  /** The merged document. Ours with nothing of theirs, when the merge refused theirs. */
  document: DocumentText;
  /** The conflicts no choice settled, each left as ours has it. */
  conflicts: EditConflict[];
  /** What stopped theirs going in, when the edits could move but the document refused. */
  refused?: string;
}

/** Whether a choice of a side settles a conflict, as `both` does not for every one. */
const isSettled = (choice: Choice | undefined) => CHOSEN_SIDES.some((side) => side === choice);

/** The edits of ours that a choice of theirs drops, of those that are left. */
function lostIn(conflicts: readonly EditConflict[], left: readonly DocumentEdit[], choose: Choose) {
  const taken = conflicts.filter((each) => choose(each) === 'theirs').map(({ over }) => over);
  return new Set(left.filter((edit) => taken.includes(edit)));
}

/** Whether a text ends in a line break. */
export const endsInBreak = ({ paragraphs }: DocumentText) =>
  paragraphs.at(-1)?.end.kind === 'paragraph';

/** Ends a text in a line break, where a paragraph after the one that ended it so has none. */
export function keepBreak({ paragraphs }: DocumentText): void {
  const last = paragraphs.at(-1);
  if (last?.end.kind === 'document') {
    last.end = { ...last.end, kind: 'paragraph' };
  }
}

/**
 * Merges two versions of a document made from `base`. A font that a version lacks and another one has
 * is no change. What conflicts stays as ours has it. The items
 * of one list in the merge are one list, unless a side set its lists apart.
 *
 * @param project - The project's styles, which name the documents' styles.
 * @param base - The version both sides came from.
 * @param ours - Our version.
 * @param theirs - Their version.
 * @param choose - The side to take in each conflict, or `both` for a paragraph that each side adds.
 *   By default none, which leaves each a conflict.
 * @returns The merged document and the conflicts left. When theirs could not go in on ours, the
 *   document has only ours (with what a choice of theirs dropped) and `refused` says why.
 * @throws {@link EditError} When a choice settled a conflict for theirs, and our other edits could
 *   not go in again on the base.
 */
export async function mergeDocument(
  project: Styles,
  base: DocumentText,
  ours: DocumentText,
  theirs: DocumentText,
  choose: Choose = () => undefined,
): Promise<MergedDocument> {
  const given = sidesInOneFont({ base, ours, theirs });
  let isBoth = false;
  const chosen: Choose = (conflict) => {
    const choice = choose(conflict);
    isBoth ||= choice === 'both';
    return choice;
  };
  const { merged, isApart } = await mergeShared(project, given, chosen, false);
  // The text of both sides goes in, so a split is no conflict where one side alone typed.
  return isBoth && isApart ? (await mergeShared(project, given, choose, true)).merged : merged;
}

/**
 * Merges versions that are in one font, with the splits and the joins of each side made in all. Says
 * whether a split stays a conflict, as it has more than one place.
 */
async function mergeShared(
  project: Styles,
  given: Sides<DocumentText>,
  choose: Choose,
  isBoth: boolean,
): Promise<{ merged: MergedDocument; isApart: boolean }> {
  const faces = facesOf(project, given);
  const shared = withSharedBreaks(
    {
      base: { text: given.base, faces: faces.base },
      ours: { text: given.ours, faces: faces.ours },
      theirs: { text: given.theirs, faces: faces.theirs },
    },
    isBoth,
  );
  if (!shared) {
    return { merged: await mergeSides(project, given, faces, choose), isApart: false };
  }
  const { versions, inBase, apart } = shared;
  const merged = await mergeSides(
    project,
    versions,
    facesOf(project, versions),
    (conflict) => choose(inBase(conflict)),
    apart,
  );
  return {
    merged: { ...merged, conflicts: merged.conflicts.map(inBase) },
    isApart: apart.length > 0,
  };
}

/** The paragraphs of each version, read. */
const facesOf = (project: Styles, { base, ours, theirs }: Sides<DocumentText>) => ({
  base: documentFaces(project, base),
  ours: documentFaces(project, ours),
  theirs: documentFaces(project, theirs),
});

/** Merges a document whose versions are in one font, each with its paragraphs, read already. */
async function mergeSides(
  project: Styles,
  { base, ours, theirs }: Sides<DocumentText>,
  sides: Sides<ParagraphFace[]>,
  choose: Choose,
  apart: readonly Run[] = [],
): Promise<MergedDocument> {
  const faces = sides.base;
  const mine = await editsFrom(project, base, ours, faces, { beside: sides.theirs });
  const other = await editsFrom(project, base, theirs, faces, {
    isAlone: leftAlone(sides, mine),
  });
  let over: DocumentEdit[] = mine;
  let document = ours;
  let { edits, conflicts } = rebaseOverText(sides, other, over, { choose, apart });
  // Each conflict names one edit of ours, and another one can stand against the same edit of theirs.
  for (
    let lost = lostIn(conflicts, over, choose);
    lost.size > 0;
    lost = lostIn(conflicts, over, choose)
  ) {
    over = over.filter((edit) => !lost.has(edit));
    // Ours without what the choice of theirs dropped, made on a copy of the base.
    document = structuredClone(base);
    await makeEdits(project, document, over);
    const faced = { ...sides, ours: documentFaces(project, document) };
    ({ edits, conflicts } = rebaseOverText(faced, other, over, { choose, apart }));
  }
  const unsettled = conflicts.filter((each) => !isSettled(choose(each)));
  const made = structuredClone(document);
  try {
    await makeEdits(project, made, editsOn(project, base, document, edits, faces));
  } catch (error) {
    if (!(error instanceof EditError)) {
      throw error;
    }
    return { document: structuredClone(document), conflicts: unsettled, refused: error.message };
  }
  if (!partsLists(base, theirs)) {
    // The edits of one list can each bring a list of their own.
    alignLists(made, listRuns(ours));
  }
  if ([base, ours, theirs].every(endsInBreak)) {
    keepBreak(made);
  }
  return { document: made, conflicts: unsettled };
}
