/**
 * The rebase of one document's change over another's, both made from one version of a project:
 * the edits theirs made, moved to where ours left the document.
 */
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { sharedStyles } from '../compare/project-compare.ts';
import type { DocumentPart } from '../document/document.ts';
import { flatten } from '../project/project.ts';
import { documentFaces } from '../compare/paragraph-faces.ts';
import { editsFrom, editsOn } from './document-edits.ts';
import { NotFoundError } from './edit-pieces.ts';
import type { Rebased, Ties } from './edit-rebase.ts';
import { leftAlone, rebaseOverText } from './text-rebase.ts';

/** Whether the binder of a version has an item. */
const holds = ({ project }: ProjectVersion, item: string) =>
  flatten(project.binder).some(({ id }) => id === item);

/**
 * Moves theirs' change to one part of one document over ours', both made from the base, as a merge
 * does: the edits to make on ours, and the conflicts, which it leaves out. A list of the base that
 * theirs adds to goes in as the same list in ours. It reads that document of each version, and no
 * other file.
 *
 * @throws {@link NotFoundError} When ours has no item with the ID `item`.
 */
export async function rebaseDocument(
  { base, ours, theirs }: Record<'base' | 'ours' | 'theirs', ProjectVersion>,
  item: string,
  part: DocumentPart,
  ties?: Ties,
): Promise<Rebased> {
  if (!holds(ours, item)) {
    throw new NotFoundError('item', `Ours has no item ${item}.`);
  }
  const text = ({ documents }: ProjectVersion) => documents.promises.text(item, part);
  const was = await text(base);
  const mine = await text(ours);
  const other = holds(theirs, item) ? await text(theirs) : was;
  const shared = sharedStyles(base.project, ours.project);
  const styled = sharedStyles(base.project, theirs.project);
  const sides = {
    base: documentFaces(shared, was),
    ours: documentFaces(shared, mine),
    theirs: documentFaces(styled, other),
  };
  const over = await editsFrom(shared, was, mine, sides.base, { beside: sides.theirs });
  const before = documentFaces(styled, was);
  const edits = await editsFrom(styled, was, other, before, {
    isAlone: leftAlone(sides, over),
  });
  const rebased = rebaseOverText(sides, edits, over, { ties });
  return { ...rebased, edits: editsOn(shared, was, mine, rebased.edits) };
}
